import { db } from "@workspace/db";
import { skinCatalogTable } from "@workspace/db/schema";
import { and, asc, eq, inArray, sql } from "drizzle-orm";
import { AppError } from "../../core/errors.js";
import { logger } from "../../lib/logger.js";
import { weaponCategoryFromHashName } from "../items/market-hash.js";

interface SteamMarketTag {
  category?: string;
  name?: string;
  category_name?: string;
}

interface SteamAssetDescription {
  classid?: string;
  market_hash_name?: string;
  name?: string;
  icon_url?: string;
  tags?: SteamMarketTag[];
}

interface SteamMarketResult {
  hash_name?: string;
  name?: string;
  sell_price?: number;
  asset_description?: SteamAssetDescription;
}

interface SteamMarketSearchResponse {
  success?: number;
  total_count?: number;
  results?: SteamMarketResult[];
}

interface FetchHttpResponse {
  readonly status: number;
  json(): Promise<unknown>;
}

type CatalogSort = "name_asc" | "price_asc" | "price_desc";
const UPSERT_BATCH_SIZE = 250;
const STEAM_FETCH_MAX_RETRIES = 3;

export interface SteamCatalogListInput {
  search?: string;
  category?: string;
  rarity?: string;
  limit?: number;
  offset?: number;
  sort?: CatalogSort;
}

export interface SteamCatalogSyncInput {
  query?: string;
  count?: number;
  maxPages?: number;
}

function parseMarketPrice(value: number | undefined): string | null {
  if (!Number.isFinite(value)) return null;
  const amount = Number(value) / 100;
  if (!Number.isFinite(amount) || amount <= 0) return null;
  return amount.toFixed(2);
}

function pickTagValue(tags: SteamMarketTag[] | undefined, candidates: string[]): string | null {
  if (!Array.isArray(tags)) return null;
  for (const tag of tags) {
    const bucket = `${tag.category ?? ""}:${tag.category_name ?? ""}`.toLowerCase();
    if (candidates.some((candidate) => bucket.includes(candidate))) {
      return tag.name?.trim() || null;
    }
  }
  return null;
}

function normalizeCategory(
  marketHashName: string,
  explicitType: string | null,
): string | null {
  if (explicitType) {
    const normalized = explicitType.toLowerCase();
    if (normalized.includes("knife")) return "Knife";
    if (normalized.includes("rifle")) return "Rifle";
    if (normalized.includes("sniper")) return "Sniper Rifle";
    if (normalized.includes("pistol")) return "Pistol";
  }

  const fallback = weaponCategoryFromHashName(marketHashName);
  return fallback === "Other" ? null : fallback;
}

function normalizeMarketResult(input: SteamMarketResult) {
  const marketHashName =
    input.asset_description?.market_hash_name?.trim() ?? input.hash_name?.trim() ?? "";
  const displayName = input.asset_description?.name?.trim() ?? input.name?.trim() ?? "";
  const steamItemId = input.asset_description?.classid?.trim() ?? "";
  if (!marketHashName || !displayName || !steamItemId) return null;

  const tags = input.asset_description?.tags;
  const weaponType = pickTagValue(tags, ["type:"]);
  const rarity = pickTagValue(tags, ["rarity", "quality"]);
  const quality = pickTagValue(tags, ["exterior", "wear"]);
  const category = normalizeCategory(marketHashName, weaponType);

  return {
    steamItemId,
    marketHashName,
    displayName,
    weaponType,
    weaponCategory: category,
    rarity,
    quality,
    isStatTrak: /stattrak/i.test(marketHashName),
    isSouvenir: /souvenir/i.test(marketHashName),
    iconUrl: input.asset_description?.icon_url
      ? `https://community.cloudflare.steamstatic.com/economy/image/${input.asset_description.icon_url}`
      : null,
    marketPrice: parseMarketPrice(input.sell_price),
  };
}

class SteamCatalogSyncService {
  async syncCatalog(input: SteamCatalogSyncInput): Promise<{
    fetched: number;
    upserted: number;
    inserted: number;
    updated: number;
    totalCount: number;
    pages: number;
    query: string;
  }> {
    const query = input.query?.trim() ?? "";
    const count = Math.min(Math.max(input.count ?? 100, 10), 100);
    const maxPages = Math.min(Math.max(input.maxPages ?? 200, 1), 500);

    let start = 0;
    let pages = 0;
    let fetched = 0;
    let totalCount = 0;
    let upserted = 0;
    let inserted = 0;
    let updated = 0;

    while (pages < maxPages) {
      const payload = await this.fetchPageWithRetry({ query, count, start });
      pages += 1;
      totalCount = payload.total_count ?? totalCount;
      const normalizedRaw = (payload.results ?? [])
        .map(normalizeMarketResult)
        .filter((entry): entry is NonNullable<typeof entry> => Boolean(entry));
      const normalized = Array.from(
        new Map(normalizedRaw.map((entry) => [entry.marketHashName, entry])).values(),
      );
      fetched += normalized.length;

      if (normalized.length === 0) {
        break;
      }

      const now = new Date();
      for (let index = 0; index < normalized.length; index += UPSERT_BATCH_SIZE) {
        const batch = normalized.slice(index, index + UPSERT_BATCH_SIZE);
        const batchResult = await this.upsertBatch(batch, now);
        inserted += batchResult.inserted;
        updated += batchResult.updated;
      }
      upserted = inserted + updated;

      start += count;
      if (start >= totalCount) {
        break;
      }
    }

    logger.info(
      {
        query,
        fetched,
        upserted,
        inserted,
        updated,
        totalCount,
        pages,
      },
      "Steam catalog sync completed",
    );

    return { query, fetched, upserted, inserted, updated, totalCount, pages };
  }

  async listCatalog(input: SteamCatalogListInput): Promise<{
    skins: Array<{
      id: number;
      steamItemId: string;
      marketHashName: string;
      displayName: string;
      weaponType: string | null;
      weaponCategory: string | null;
      rarity: string | null;
      quality: string | null;
      isStatTrak: boolean;
      isSouvenir: boolean;
      iconUrl: string | null;
      marketPrice: number | null;
      lastSeenAt: string;
    }>;
    total: number;
  }> {
    const limit = Math.min(Math.max(input.limit ?? 100, 1), 200);
    const offset = Math.max(input.offset ?? 0, 0);
    const search = input.search?.trim();
    const category = input.category?.trim();
    const rarity = input.rarity?.trim();
    const sort = input.sort ?? "name_asc";

    const clauses = [];
    if (search) {
      const pattern = `%${search.replace(/[%_]/g, "\\$&")}%`;
      clauses.push(
        sql`${skinCatalogTable.marketHashName} ILIKE ${pattern} ESCAPE '\\'`,
      );
    }
    if (category) {
      clauses.push(eq(skinCatalogTable.weaponCategory, category));
    }
    if (rarity) {
      clauses.push(eq(skinCatalogTable.rarity, rarity));
    }

    const whereClause =
      clauses.length === 0 ? undefined : clauses.length === 1 ? clauses[0] : and(...clauses);

    const sortOrder =
      sort === "price_asc"
        ? [asc(skinCatalogTable.marketPrice), asc(skinCatalogTable.marketHashName)]
        : sort === "price_desc"
          ? [sql`${skinCatalogTable.marketPrice} DESC NULLS LAST`, asc(skinCatalogTable.marketHashName)]
          : [asc(skinCatalogTable.marketHashName)];

    const [rows, countRows] = await Promise.all([
      db.query.skinCatalogTable.findMany({
        where: whereClause,
        orderBy: sortOrder,
        limit,
        offset,
      }),
      db
        .select({ count: sql<number>`count(*)::int` })
        .from(skinCatalogTable)
        .where(whereClause),
    ]);

    return {
      skins: rows.map((entry) => ({
        id: entry.id,
        steamItemId: entry.steamItemId,
        marketHashName: entry.marketHashName,
        displayName: entry.displayName,
        weaponType: entry.weaponType,
        weaponCategory: entry.weaponCategory,
        rarity: entry.rarity,
        quality: entry.quality,
        isStatTrak: entry.isStatTrak,
        isSouvenir: entry.isSouvenir,
        iconUrl: entry.iconUrl,
        marketPrice: entry.marketPrice ? parseFloat(entry.marketPrice) : null,
        lastSeenAt: entry.lastSeenAt.toISOString(),
      })),
      total: countRows[0]?.count ?? 0,
    };
  }

  private async fetchPage(input: {
    query: string;
    count: number;
    start: number;
  }): Promise<SteamMarketSearchResponse> {
    // Steam blocks datacenter IPs (404/403 on market endpoints from
    // Vercel etc.). STEAM_MARKET_BASE_URL points at a residential-IP
    // relay, mirroring STEAM_INVENTORY_BASE_URL for inventory sync.
    const marketBase =
      process.env.STEAM_MARKET_BASE_URL?.trim() ||
      "https://steamcommunity.com";
    const url = new URL("/market/search/render/", marketBase);
    url.searchParams.set("appid", "730");
    url.searchParams.set("norender", "1");
    url.searchParams.set("count", String(input.count));
    url.searchParams.set("start", String(input.start));
    if (input.query) {
      url.searchParams.set("q", input.query);
    }

    const controller = new AbortController();
    const timeout = setTimeout(() => controller.abort(), 15_000);

    try {
      const response = (await globalThis.fetch(url, {
        method: "GET",
        signal: controller.signal,
      })) as FetchHttpResponse;
      if (response.status >= 400) {
        throw new AppError(
          "STEAM_MARKET_FETCH_FAILED",
          `Steam market request failed with status ${response.status}`,
          502,
        );
      }
      const payload = (await response.json()) as SteamMarketSearchResponse;
      if (payload.success !== 1) {
        throw new AppError(
          "STEAM_MARKET_FETCH_FAILED",
          "Steam market endpoint returned unsuccessful payload",
          502,
        );
      }
      return payload;
    } catch (err) {
      if (err instanceof AppError) throw err;
      throw new AppError(
        "STEAM_MARKET_FETCH_FAILED",
        "Failed to fetch Steam market catalog",
        502,
        { reason: err instanceof Error ? err.message : String(err) },
      );
    } finally {
      clearTimeout(timeout);
    }
  }

  private async fetchPageWithRetry(input: {
    query: string;
    count: number;
    start: number;
  }): Promise<SteamMarketSearchResponse> {
    let attempt = 0;
    let lastError: unknown;
    while (attempt < STEAM_FETCH_MAX_RETRIES) {
      try {
        return await this.fetchPage(input);
      } catch (err) {
        lastError = err;
        attempt += 1;
        if (attempt >= STEAM_FETCH_MAX_RETRIES) break;
        const backoffMs = 350 * 2 ** (attempt - 1);
        await new Promise((resolve) => setTimeout(resolve, backoffMs));
      }
    }
    if (lastError instanceof AppError) {
      throw lastError;
    }
    throw new AppError(
      "STEAM_MARKET_FETCH_FAILED",
      "Failed to fetch Steam market catalog after retries",
      502,
      { reason: lastError instanceof Error ? lastError.message : String(lastError) },
    );
  }

  private async upsertBatch(
    batch: Array<NonNullable<ReturnType<typeof normalizeMarketResult>>>,
    now: Date,
  ): Promise<{ inserted: number; updated: number }> {
    const names = batch.map((entry) => entry.marketHashName);
    const existingRows = await db.query.skinCatalogTable.findMany({
      where: inArray(skinCatalogTable.marketHashName, names),
      columns: {
        marketHashName: true,
      },
      limit: names.length,
    });
    const existingNames = new Set(existingRows.map((row) => row.marketHashName));
    await db
      .insert(skinCatalogTable)
      .values(
        batch.map((entry) => ({
          ...entry,
          firstSeenAt: now,
          lastSeenAt: now,
          createdAt: now,
          updatedAt: now,
        })),
      )
      .onConflictDoUpdate({
        target: skinCatalogTable.marketHashName,
        set: {
          steamItemId: sql`excluded.steam_item_id`,
          displayName: sql`excluded.display_name`,
          weaponType: sql`excluded.weapon_type`,
          weaponCategory: sql`excluded.weapon_category`,
          rarity: sql`excluded.rarity`,
          quality: sql`excluded.quality`,
          isStatTrak: sql`excluded.is_stat_trak`,
          isSouvenir: sql`excluded.is_souvenir`,
          iconUrl: sql`excluded.icon_url`,
          marketPrice: sql`excluded.market_price`,
          lastSeenAt: now,
          updatedAt: now,
        },
      });

    const updated = existingNames.size;
    const inserted = batch.length - updated;
    return { inserted, updated };
  }
}

export const steamCatalogSyncService = new SteamCatalogSyncService();
