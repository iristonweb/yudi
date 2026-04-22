import { db } from "@workspace/db";
import { itemsTable } from "@workspace/db/schema";
import { and, eq } from "drizzle-orm";
import { AppError } from "../../core/errors.js";
import { logger } from "../../lib/logger.js";

interface SteamInventoryAsset {
  assetid: string;
  classid: string;
  instanceid: string;
}

interface SteamInventoryAction {
  link?: string;
  name?: string;
}

interface SteamInventoryTag {
  category?: string;
  name?: string;
}

interface SteamInventoryDescription {
  classid: string;
  instanceid: string;
  market_hash_name?: string;
  icon_url?: string;
  icon_url_large?: string;
  market_actions?: SteamInventoryAction[];
  actions?: SteamInventoryAction[];
  tags?: SteamInventoryTag[];
}

interface SteamInventoryResponse {
  success?: number;
  total_inventory_count?: number;
  assets?: SteamInventoryAsset[];
  descriptions?: SteamInventoryDescription[];
  last_assetid?: string;
}

/** Explicit fetch response contract to avoid `Response` type collisions in build env. */
interface FetchHttpResponse {
  readonly status: number;
  json(): Promise<unknown>;
}

type ItemCondition =
  | "factory_new"
  | "minimal_wear"
  | "field_tested"
  | "well_worn"
  | "battle_scarred";

export interface NormalizedInventoryItem {
  assetId: string;
  steamItemId: string;
  marketHashName: string;
  iconUrl: string | null;
  inspectUrl: string | null;
  condition: ItemCondition | null;
  rarity: string | null;
  isStatTrak: boolean;
  isSouvenir: boolean;
}

const CACHE_TTL_MS = 60_000;
const DEFAULT_APP_ID = "730";
const DEFAULT_CONTEXT_ID = "2";
const STEAM_INVENTORY_BASE_URL = "https://steamcommunity.com";

function parseRefreshFlag(value: unknown): boolean {
  if (typeof value !== "string") return false;
  const normalized = value.trim().toLowerCase();
  return normalized === "1" || normalized === "true" || normalized === "yes";
}

function parseConditionFromHashName(name: string): ItemCondition | null {
  const match = /\(([^)]+)\)\s*$/.exec(name);
  const suffix = match?.[1]?.trim().toLowerCase();
  if (!suffix) return null;

  if (suffix === "factory new") return "factory_new";
  if (suffix === "minimal wear") return "minimal_wear";
  if (suffix === "field-tested") return "field_tested";
  if (suffix === "well-worn") return "well_worn";
  if (suffix === "battle-scarred") return "battle_scarred";
  return null;
}

function normalizeInspectUrl(
  actionLink: string | undefined,
  steamId: string,
  assetId: string,
): string | null {
  if (!actionLink) return null;
  return actionLink
    .replace(/%owner_steamid%/g, steamId)
    .replace(/%assetid%/g, assetId)
    .replace(/%d%/g, "0");
}

function normalizeInventoryItem(
  steamId: string,
  asset: SteamInventoryAsset,
  description?: SteamInventoryDescription,
): NormalizedInventoryItem | null {
  const marketHashName = description?.market_hash_name?.trim();
  if (!marketHashName) {
    return null;
  }

  const inspectAction =
    description?.market_actions?.find((a) => a.link?.includes("%assetid%")) ??
    description?.actions?.find((a) => a.link?.includes("%assetid%"));

  const rarityTag = description?.tags?.find(
    (tag) => tag.category?.toLowerCase() === "rarity",
  );

  return {
    assetId: asset.assetid,
    steamItemId: asset.classid,
    marketHashName,
    iconUrl: description?.icon_url_large ?? description?.icon_url ?? null,
    inspectUrl: normalizeInspectUrl(inspectAction?.link, steamId, asset.assetid),
    condition: parseConditionFromHashName(marketHashName),
    rarity: rarityTag?.name?.trim() || null,
    isStatTrak: /stattrak/i.test(marketHashName),
    isSouvenir: /souvenir/i.test(marketHashName),
  };
}

class SteamInventorySyncService {
  private readonly cache = new Map<
    string,
    { cachedAt: string; expiresAt: number; items: NormalizedInventoryItem[] }
  >();

  async syncUserInventory(input: {
    steamId: string;
    userId: number;
    refresh?: unknown;
  }): Promise<{
    items: NormalizedInventoryItem[];
    totalCount: number;
    cached: boolean;
    cachedAt: string;
  }> {
    const refresh = parseRefreshFlag(input.refresh);
    const cached = this.cache.get(input.steamId);
    if (!refresh && cached && cached.expiresAt > Date.now()) {
      return {
        items: cached.items,
        totalCount: cached.items.length,
        cached: true,
        cachedAt: cached.cachedAt,
      };
    }

    const items = await this.fetchSteamInventory(input.steamId);
    await this.upsertItems(input.userId, items);

    const cachedAt = new Date().toISOString();
    this.cache.set(input.steamId, {
      items,
      cachedAt,
      expiresAt: Date.now() + CACHE_TTL_MS,
    });

    return {
      items,
      totalCount: items.length,
      cached: false,
      cachedAt,
    };
  }

  private async fetchSteamInventory(
    steamId: string,
  ): Promise<NormalizedInventoryItem[]> {
    const appId = process.env.STEAM_INVENTORY_APP_ID?.trim() || DEFAULT_APP_ID;
    const contextId =
      process.env.STEAM_INVENTORY_CONTEXT_ID?.trim() || DEFAULT_CONTEXT_ID;
    const count = Math.min(
      Math.max(
        parseInt(process.env.STEAM_INVENTORY_PAGE_SIZE ?? "2000", 10) || 2000,
        100,
      ),
      5000,
    );

    const items: NormalizedInventoryItem[] = [];
    let startAssetId: string | undefined;
    let guard = 0;

    do {
      guard += 1;
      if (guard > 10) {
        logger.warn({ steamId }, "Steam inventory pagination guard reached");
        break;
      }

      const payload = await this.fetchInventoryPage({
        steamId,
        appId,
        contextId,
        count,
        startAssetId,
      });

      const descriptions = new Map<string, SteamInventoryDescription>();
      for (const desc of payload.descriptions ?? []) {
        descriptions.set(`${desc.classid}_${desc.instanceid}`, desc);
      }

      for (const asset of payload.assets ?? []) {
        const desc = descriptions.get(`${asset.classid}_${asset.instanceid}`);
        const normalized = normalizeInventoryItem(steamId, asset, desc);
        if (normalized) {
          items.push(normalized);
        }
      }

      startAssetId = payload.last_assetid;
    } while (startAssetId);

    return items;
  }

  private async fetchInventoryPage(input: {
    steamId: string;
    appId: string;
    contextId: string;
    count: number;
    startAssetId?: string;
  }): Promise<SteamInventoryResponse> {
    const url = new URL(
      `${STEAM_INVENTORY_BASE_URL}/inventory/${input.steamId}/${input.appId}/${input.contextId}`,
    );
    url.searchParams.set("l", "english");
    url.searchParams.set("count", String(input.count));
    if (input.startAssetId) {
      url.searchParams.set("start_assetid", input.startAssetId);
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
          "STEAM_INVENTORY_FETCH_FAILED",
          `Steam inventory request failed with status ${response.status}`,
          502,
        );
      }

      const payload = (await response.json()) as SteamInventoryResponse;
      if (payload.success !== 1) {
        throw new AppError(
          "STEAM_INVENTORY_FETCH_FAILED",
          "Steam inventory endpoint returned unsuccessful payload",
          502,
        );
      }

      return payload;
    } catch (err) {
      if (err instanceof AppError) {
        throw err;
      }
      throw new AppError(
        "STEAM_INVENTORY_FETCH_FAILED",
        "Failed to fetch Steam inventory",
        502,
        {
          reason: err instanceof Error ? err.message : String(err),
        },
      );
    } finally {
      clearTimeout(timeout);
    }
  }

  private async upsertItems(
    userId: number,
    latestItems: NormalizedInventoryItem[],
  ): Promise<void> {
    const existingItems = await db.query.itemsTable.findMany({
      where: eq(itemsTable.ownerId, userId),
    });
    const byAsset = new Map(existingItems.map((item) => [item.assetId, item]));
    const seenAssetIds = new Set<string>();

    await db.transaction(async (tx) => {
      for (const item of latestItems) {
        seenAssetIds.add(item.assetId);
        const existing = byAsset.get(item.assetId);

        if (existing) {
          const nextStatus =
            existing.status === "withdrawn" ? ("available" as const) : existing.status;
          await tx
            .update(itemsTable)
            .set({
              steamItemId: item.steamItemId,
              marketHashName: item.marketHashName,
              iconUrl: item.iconUrl,
              inspectUrl: item.inspectUrl,
              condition: item.condition,
              rarity: item.rarity,
              isStatTrak: item.isStatTrak,
              isSouvenir: item.isSouvenir,
              status: nextStatus,
              updatedAt: new Date(),
            })
            .where(
              and(eq(itemsTable.ownerId, userId), eq(itemsTable.assetId, item.assetId)),
            );
          continue;
        }

        await tx.insert(itemsTable).values({
          ownerId: userId,
          assetId: item.assetId,
          steamItemId: item.steamItemId,
          marketHashName: item.marketHashName,
          iconUrl: item.iconUrl,
          inspectUrl: item.inspectUrl,
          condition: item.condition,
          rarity: item.rarity,
          isStatTrak: item.isStatTrak,
          isSouvenir: item.isSouvenir,
          status: "available",
        });
      }

      for (const item of existingItems) {
        if (seenAssetIds.has(item.assetId)) continue;
        if (item.status === "withdrawn") continue;
        if (item.status !== "available") continue;

        await tx
          .update(itemsTable)
          .set({ status: "withdrawn", updatedAt: new Date() })
          .where(and(eq(itemsTable.ownerId, userId), eq(itemsTable.assetId, item.assetId)));
      }
    });
  }
}

export const steamInventorySyncService = new SteamInventorySyncService();
