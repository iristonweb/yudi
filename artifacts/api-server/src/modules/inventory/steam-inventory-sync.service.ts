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
  readonly statusText?: string;
  json(): Promise<unknown>;
}

type SyncFetchFailureSource =
  | "steam_upstream_http"
  | "steam_payload_unsuccessful"
  | "steam_payload_invalid_json"
  | "steam_timeout"
  | "steam_network";

interface SyncDiagnostics {
  pagesFetched: number;
  totalInventoryCount: number;
  totalAssets: number;
  totalDescriptions: number;
  normalizedItems: number;
  assetsMissingDescription: number;
  skippedMissingMarketHash: number;
}

interface FetchSteamInventoryResult {
  items: NormalizedInventoryItem[];
  diagnostics: SyncDiagnostics;
}

interface SyncTrustDecision {
  trusted: boolean;
  reason: string | null;
}

type SyncStatus = "trusted" | "suspicious";

interface UpsertSummary {
  inserted: number;
  updated: number;
  restored: number;
  withdrawn: number;
  skippedWithdrawn: number;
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

function normalizeIconUrl(icon: string | undefined): string | null {
  if (!icon) return null;
  if (/^https?:\/\//i.test(icon)) return icon;
  return `https://community.cloudflare.steamstatic.com/economy/image/${icon}`;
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
    iconUrl: normalizeIconUrl(description?.icon_url_large ?? description?.icon_url),
    inspectUrl: normalizeInspectUrl(inspectAction?.link, steamId, asset.assetid),
    condition: parseConditionFromHashName(marketHashName),
    rarity: rarityTag?.name?.trim() || null,
    isStatTrak: /stattrak/i.test(marketHashName),
    isSouvenir: /souvenir/i.test(marketHashName),
  };
}

function decideSyncTrust(diagnostics: SyncDiagnostics): SyncTrustDecision {
  if (diagnostics.pagesFetched === 0) {
    return { trusted: false, reason: "steam-response-empty" };
  }

  const rawEmpty =
    diagnostics.totalAssets === 0 &&
    diagnostics.totalDescriptions === 0 &&
    diagnostics.totalInventoryCount === 0;
  if (rawEmpty) {
    return { trusted: true, reason: null };
  }

  if (diagnostics.totalInventoryCount > 0 && diagnostics.totalAssets === 0) {
    return { trusted: false, reason: "inventory-count-without-assets" };
  }

  if (diagnostics.totalAssets > 0 && diagnostics.normalizedItems === 0) {
    return { trusted: false, reason: "all-assets-filtered-out" };
  }

  return { trusted: true, reason: null };
}

function buildSyncWarning(reason: string | null): string | null {
  if (!reason) return null;
  if (reason === "inventory-count-without-assets") {
    return "Steam inventory reported item count but returned no assets.";
  }
  if (reason === "all-assets-filtered-out") {
    return "Steam response assets could not be normalized into marketable items.";
  }
  if (reason === "steam-response-empty") {
    return "Steam inventory response was empty.";
  }
  return "Steam inventory response looked suspicious.";
}

class SteamInventorySyncService {
  private readonly cache = new Map<
    string,
    {
      cachedAt: string;
      expiresAt: number;
      items: NormalizedInventoryItem[];
      syncStatus: SyncStatus;
      syncWarning: string | null;
      diagnostics: SyncDiagnostics | null;
    }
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
    syncStatus: SyncStatus;
    syncWarning: string | null;
    diagnostics: SyncDiagnostics | null;
    upsertSummary: UpsertSummary | null;
  }> {
    const refresh = parseRefreshFlag(input.refresh);
    const cached = this.cache.get(input.steamId);
    if (!refresh && cached && cached.expiresAt > Date.now()) {
      return {
        items: cached.items,
        totalCount: cached.items.length,
        cached: true,
        cachedAt: cached.cachedAt,
        syncStatus: cached.syncStatus,
        syncWarning: cached.syncWarning,
        diagnostics: cached.diagnostics,
        upsertSummary: null,
      };
    }

    const { items, diagnostics } = await this.fetchSteamInventory(input.steamId);
    const trustDecision = decideSyncTrust(diagnostics);
    const syncWarning = buildSyncWarning(trustDecision.reason);
    const upsertSummary = await this.upsertItems(input.userId, items, {
      allowWithdraw: trustDecision.trusted,
    });

    if (!trustDecision.trusted) {
      logger.warn(
        {
          steamId: input.steamId,
          userId: input.userId,
          reason: trustDecision.reason,
          diagnostics,
          upsertSummary,
        },
        "Steam inventory sync marked suspicious; skipped withdrawn transition",
      );
    }

    logger.info(
      {
        steamId: input.steamId,
        userId: input.userId,
        refresh,
        trustedSync: trustDecision.trusted,
        trustReason: trustDecision.reason,
        diagnostics,
        upsertSummary,
      },
      "Steam inventory sync completed",
    );

    const cachedAt = new Date().toISOString();
    this.cache.set(input.steamId, {
      items,
      cachedAt,
      expiresAt: Date.now() + CACHE_TTL_MS,
      syncStatus: trustDecision.trusted ? "trusted" : "suspicious",
      syncWarning,
      diagnostics,
    });

    return {
      items,
      totalCount: items.length,
      cached: false,
      cachedAt,
      syncStatus: trustDecision.trusted ? "trusted" : "suspicious",
      syncWarning,
      diagnostics,
      upsertSummary,
    };
  }

  private async fetchSteamInventory(
    steamId: string,
  ): Promise<FetchSteamInventoryResult> {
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
    let pagesFetched = 0;
    let totalAssets = 0;
    let totalDescriptions = 0;
    let assetsMissingDescription = 0;
    let skippedMissingMarketHash = 0;
    let totalInventoryCount = 0;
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
      pagesFetched += 1;
      totalAssets += payload.assets?.length ?? 0;
      totalDescriptions += payload.descriptions?.length ?? 0;
      totalInventoryCount = Math.max(totalInventoryCount, payload.total_inventory_count ?? 0);

      const descriptions = new Map<string, SteamInventoryDescription>();
      for (const desc of payload.descriptions ?? []) {
        descriptions.set(`${desc.classid}_${desc.instanceid}`, desc);
      }

      for (const asset of payload.assets ?? []) {
        const desc = descriptions.get(`${asset.classid}_${asset.instanceid}`);
        if (!desc) {
          assetsMissingDescription += 1;
        }
        const normalized = normalizeInventoryItem(steamId, asset, desc);
        if (normalized) {
          items.push(normalized);
          continue;
        }
        if (desc && !desc.market_hash_name?.trim()) {
          skippedMissingMarketHash += 1;
        }
      }

      startAssetId = payload.last_assetid;
    } while (startAssetId);

    return {
      items,
      diagnostics: {
        pagesFetched,
        totalInventoryCount,
        totalAssets,
        totalDescriptions,
        normalizedItems: items.length,
        assetsMissingDescription,
        skippedMissingMarketHash,
      },
    };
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
    const upstreamPath = `/inventory/${input.steamId}/${input.appId}/${input.contextId}`;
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
          {
            source: "steam_upstream_http" satisfies SyncFetchFailureSource,
            upstreamStatus: response.status,
            upstreamStatusText: response.statusText ?? null,
            upstreamPath,
          },
        );
      }

      let payload: SteamInventoryResponse;
      try {
        payload = (await response.json()) as SteamInventoryResponse;
      } catch (err) {
        throw new AppError(
          "STEAM_INVENTORY_FETCH_FAILED",
          "Steam inventory endpoint returned an invalid JSON payload",
          502,
          {
            source: "steam_payload_invalid_json" satisfies SyncFetchFailureSource,
            upstreamPath,
            reason: err instanceof Error ? err.message : String(err),
          },
        );
      }
      if (payload.success !== 1) {
        throw new AppError(
          "STEAM_INVENTORY_FETCH_FAILED",
          "Steam inventory endpoint returned unsuccessful payload",
          502,
          {
            source: "steam_payload_unsuccessful" satisfies SyncFetchFailureSource,
            upstreamPath,
            steamSuccess: payload.success ?? null,
          },
        );
      }

      return payload;
    } catch (err) {
      if (err instanceof AppError) {
        throw err;
      }
      const isAbort = err instanceof Error && err.name === "AbortError";
      throw new AppError(
        "STEAM_INVENTORY_FETCH_FAILED",
        isAbort
          ? "Steam inventory request timed out while contacting Steam"
          : "Failed to fetch Steam inventory",
        502,
        {
          source: isAbort
            ? ("steam_timeout" satisfies SyncFetchFailureSource)
            : ("steam_network" satisfies SyncFetchFailureSource),
          upstreamPath,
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
    options: { allowWithdraw: boolean },
  ): Promise<UpsertSummary> {
    const existingItems = await db.query.itemsTable.findMany({
      where: eq(itemsTable.ownerId, userId),
    });
    const byAsset = new Map(existingItems.map((item) => [item.assetId, item]));
    const seenAssetIds = new Set<string>();
    const summary: UpsertSummary = {
      inserted: 0,
      updated: 0,
      restored: 0,
      withdrawn: 0,
      skippedWithdrawn: 0,
    };

    await db.transaction(async (tx) => {
      for (const item of latestItems) {
        seenAssetIds.add(item.assetId);
        const existing = byAsset.get(item.assetId);

        if (existing) {
          const nextStatus =
            existing.status === "withdrawn" ? ("available" as const) : existing.status;
          if (existing.status === "withdrawn") {
            summary.restored += 1;
          }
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
          summary.updated += 1;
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
        summary.inserted += 1;
      }

      for (const item of existingItems) {
        if (seenAssetIds.has(item.assetId)) continue;
        if (item.status === "withdrawn") continue;
        if (item.status !== "available") continue;
        if (!options.allowWithdraw) {
          summary.skippedWithdrawn += 1;
          continue;
        }

        await tx
          .update(itemsTable)
          .set({ status: "withdrawn", updatedAt: new Date() })
          .where(and(eq(itemsTable.ownerId, userId), eq(itemsTable.assetId, item.assetId)));
        summary.withdrawn += 1;
      }
    });
    return summary;
  }
}

export const steamInventorySyncService = new SteamInventorySyncService();
