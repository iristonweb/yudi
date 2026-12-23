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

/**
 * Legacy `/profiles/{steamId}/inventory/json/{appId}/{contextId}/` payload.
 * In late 2025 Steam started refusing anonymous server-side calls to the
 * newer `/inventory/{steamId}/...` endpoint (401/403) while the legacy
 * profile endpoint still answers with this shape, so it is tried FIRST.
 */
interface SteamLegacyAsset {
  id: string;
  classid: string;
  instanceid: string;
  amount?: string;
  pos?: number;
}

interface SteamLegacyInventoryResponse {
  success?: boolean | number;
  Error?: string;
  rgInventory?: Record<string, SteamLegacyAsset>;
  rgDescriptions?: Record<string, SteamInventoryDescription>;
  rgCurrency?: unknown[];
  total_inventory_count?: number;
}

/** Explicit fetch response contract to avoid `Response` type collisions in build env. */
interface FetchHttpResponse {
  readonly status: number;
  readonly statusText?: string;
  readonly headers?: { get(name: string): string | null };
  json(): Promise<unknown>;
}

type SyncFetchFailureSource =
  | "steam_upstream_http"
  | "steam_payload_unsuccessful"
  | "steam_payload_invalid_json"
  | "steam_timeout"
  | "steam_network"
  | "steam_rate_limited"
  | "steam_access_denied";

type SyncEndpoint = "legacy" | "paginated";

interface SyncDiagnostics {
  endpoint: SyncEndpoint;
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
  /** Internal items.id — the frontend needs it to create listings. */
  itemId: number;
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
const DEFAULT_STEAM_COMMUNITY_BASE_URL = "https://steamcommunity.com";

/**
 * Minimum interval between live Steam sync attempts per Steam ID. Impatient
 * "Sync" clicks (and cold serverless instances on page loads) are the fastest
 * way to earn the whole deployment a hard 429 from Steam, so within this window
 * the latest synced inventory (memory cache, else DB) is served instead.
 * Tunable via STEAM_INVENTORY_MIN_SYNC_INTERVAL_MS.
 */
const DEFAULT_MIN_SYNC_INTERVAL_MS = 60_000;
const MAX_MIN_SYNC_INTERVAL_MS = 600_000;
const DEFAULT_STALE_RATE_LIMIT_WARNING =
  "Steam rate limited the sync request; showing the last successful sync.";
const DEFAULT_STALE_FETCH_WARNING =
  "Steam inventory sync failed; showing the last successful sync.";
const THROTTLED_SYNC_WARNING =
  "Live sync throttled: the previous live sync was less than a minute ago; showing the latest synced inventory.";

/**
 * Steam aggressively blocks/rate-limits anonymous inventory requests from
 * datacenter IPs (Vercel/AWS). When that becomes a production problem, point
 * STEAM_INVENTORY_BASE_URL at a tiny relay with a residential IP that
 * forwards to steamcommunity.com — no code change required.
 */
function steamCommunityBaseUrl(): string {
  const raw = process.env.STEAM_INVENTORY_BASE_URL?.trim();
  return raw ? raw.replace(/\/+$/, "") : DEFAULT_STEAM_COMMUNITY_BASE_URL;
}

/**
 * Steam's community endpoints frequently refuse bare Node fetches from
 * datacenter IPs (401/403). Sending browser-like headers keeps the upstream
 * CDN happy; the User-Agent is required, not optional.
 */
const STEAM_BROWSER_LIKE_HEADERS: Record<string, string> = {
  "User-Agent":
    "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36",
  Accept: "application/json, text/plain, */*",
  "Accept-Language": "en-US,en;q=0.9",
};

const FETCH_TIMEOUT_MS = 15_000;
const RATE_LIMIT_RETRY_MAX_ATTEMPTS = 2;
const RATE_LIMIT_RETRY_BASE_MS = 1_500;
const RATE_LIMIT_RETRY_MAX_MS = 3_000;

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
    // Internal items.id is assigned at upsert; 0 marks a not-yet-persisted item.
    itemId: 0,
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

function isSteamAccessDeniedError(err: unknown): boolean {
  return (
    err instanceof AppError &&
    (err.details as { source?: unknown } | undefined)?.source === "steam_access_denied"
  );
}

function describeErrorForLog(err: unknown): Record<string, unknown> {
  if (err instanceof AppError) {
    return { code: err.code, message: err.message, details: err.details ?? null };
  }
  return { message: err instanceof Error ? err.message : String(err) };
}

interface SyncCacheEntry {
  cachedAt: string;
  expiresAt: number;
  items: NormalizedInventoryItem[];
  syncStatus: SyncStatus;
  syncWarning: string | null;
  diagnostics: SyncDiagnostics | null;
}

/**
 * Result served without a fresh live Steam fetch: either a throttled live
 * sync (memory cache or DB rows) or a stale-if-error fallback from the DB.
 */
interface ThrottledSyncResult {
  items: NormalizedInventoryItem[];
  totalCount: number;
  cached: boolean;
  cachedAt: string;
  syncStatus: SyncStatus;
  syncWarning: string | null;
  diagnostics: SyncDiagnostics | null;
  upsertSummary: UpsertSummary | null;
}

class SteamInventorySyncService {
  private readonly cache = new Map<string, SyncCacheEntry>();

  /** Timestamp of the last live Steam sync attempt per Steam ID. */
  private readonly lastLiveSyncAt = new Map<string, number>();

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

    const throttled = await this.serveThrottledInventory(input, cached);
    if (throttled) {
      return throttled;
    }

    let items: NormalizedInventoryItem[];
    let diagnostics: SyncDiagnostics;
    try {
      ({ items, diagnostics } = await this.fetchSteamInventory(input.steamId));
      this.lastLiveSyncAt.set(input.steamId, Date.now());
    } catch (err) {
      // A definitive "profile/inventory is private" answer must stay visible:
      // masking it with stale data would hide the exact setting the user has
      // to change, so it is rethrown untouched.
      if (err instanceof AppError && err.code === "STEAM_INVENTORY_PRIVATE") {
        throw err;
      }
      // A failed live attempt still counts toward the throttle window.
      this.lastLiveSyncAt.set(input.steamId, Date.now());
      const stale = await this.serveStaleInventoryOnSyncError(input, err);
      if (stale) {
        return stale;
      }
      throw err;
    }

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

  /**
   * Live-sync throttle: when the previous live Steam attempt for this user is
   * fresher than STEAM_INVENTORY_MIN_SYNC_INTERVAL_MS, serve the latest
   * synced inventory (memory cache, else DB rows) instead of hitting Steam
   * again. Returns null when the window has passed or when there is no synced
   * data to serve yet, in which case a live sync proceeds as usual.
   */
  private async serveThrottledInventory(
    input: { steamId: string; userId: number },
    cached: SyncCacheEntry | undefined,
  ): Promise<ThrottledSyncResult | null> {
    const minIntervalMs = this.minSyncIntervalMs();
    const sinceLastLiveMs =
      Date.now() - (this.lastLiveSyncAt.get(input.steamId) ?? 0);
    if (sinceLastLiveMs < minIntervalMs) {
      if (cached) {
        logger.info(
          {
            steamId: input.steamId,
            userId: input.userId,
            sinceLastLiveMs,
            minIntervalMs,
          },
          "Steam inventory live sync throttled; serving cached inventory",
        );
        return {
          items: cached.items,
          totalCount: cached.items.length,
          cached: true,
          cachedAt: cached.cachedAt,
          syncStatus: cached.syncStatus,
          syncWarning: cached.syncWarning ?? THROTTLED_SYNC_WARNING,
          diagnostics: cached.diagnostics,
          upsertSummary: null,
        };
      }

      const dbInventory = await this.loadDbInventory(input.userId);
      if (dbInventory) {
        logger.info(
          {
            steamId: input.steamId,
            userId: input.userId,
            sinceLastLiveMs,
            minIntervalMs,
            staleItems: dbInventory.items.length,
          },
          "Steam inventory live sync throttled; serving last successful sync from DB",
        );
        return {
          items: dbInventory.items,
          totalCount: dbInventory.items.length,
          cached: true,
          cachedAt: dbInventory.lastSyncedAt.toISOString(),
          syncStatus: "trusted",
          syncWarning: THROTTLED_SYNC_WARNING,
          diagnostics: null,
          upsertSummary: null,
        };
      }
    }
    return null;
  }

  /**
   * Stale-if-error: when a live sync fails with a transient upstream error
   * (rate limit, network, 5xx) and the user has previously synced items, the
   * last successful sync is served from the DB with a warning instead of
   * failing the request. Only STEAM_INVENTORY_PRIVATE is exempt — see
   * syncUserInventory. Returns null when there is nothing to serve.
   */
  private async serveStaleInventoryOnSyncError(
    input: { steamId: string; userId: number },
    err: unknown,
  ): Promise<ThrottledSyncResult | null> {
    if (
      !(err instanceof AppError) ||
      (err.code !== "STEAM_INVENTORY_RATE_LIMITED" &&
        err.code !== "STEAM_INVENTORY_FETCH_FAILED")
    ) {
      return null;
    }

    const dbInventory = await this.loadDbInventory(input.userId);
    if (!dbInventory) {
      return null;
    }

    logger.warn(
      {
        steamId: input.steamId,
        userId: input.userId,
        code: err.code,
        steamSyncErrorDetails: err.details ?? null,
        staleItems: dbInventory.items.length,
        lastSyncedAt: dbInventory.lastSyncedAt.toISOString(),
      },
      "Steam inventory sync failed; serving last successful sync from DB",
    );
    return {
      items: dbInventory.items,
      totalCount: dbInventory.items.length,
      cached: true,
      cachedAt: dbInventory.lastSyncedAt.toISOString(),
      syncStatus: "trusted",
      syncWarning:
        err.code === "STEAM_INVENTORY_RATE_LIMITED"
          ? DEFAULT_STALE_RATE_LIMIT_WARNING
          : DEFAULT_STALE_FETCH_WARNING,
      diagnostics: null,
      upsertSummary: null,
    };
  }

  /**
   * Load the user's last synced inventory from Postgres. Serverless instances
   * are cold most of the time, so the DB — not the in-memory cache — is the
   * source of truth for "what did the last successful sync look like".
   * Rows marked withdrawn are filtered out to match live-sync semantics.
   */
  private async loadDbInventory(
    userId: number,
  ): Promise<{ items: NormalizedInventoryItem[]; lastSyncedAt: Date } | null> {
    const rows = await db.query.itemsTable.findMany({
      where: eq(itemsTable.ownerId, userId),
    });
    if (rows.length === 0) {
      return null;
    }

    const items: NormalizedInventoryItem[] = [];
    for (const row of rows) {
      if (row.status === "withdrawn") continue;
      items.push({
        itemId: row.id,
        assetId: row.assetId,
        steamItemId: row.steamItemId,
        marketHashName: row.marketHashName,
        iconUrl: row.iconUrl ?? null,
        inspectUrl: row.inspectUrl ?? null,
        condition: row.condition ?? null,
        rarity: row.rarity ?? null,
        isStatTrak: row.isStatTrak,
        isSouvenir: row.isSouvenir,
      });
    }

    const lastSyncedAt = rows.reduce(
      (latest, row) => (row.updatedAt > latest ? row.updatedAt : latest),
      rows[0].updatedAt,
    );
    return { items, lastSyncedAt };
  }

  private minSyncIntervalMs(): number {
    const raw = Number(process.env.STEAM_INVENTORY_MIN_SYNC_INTERVAL_MS);
    if (!Number.isFinite(raw) || raw < 0) {
      return DEFAULT_MIN_SYNC_INTERVAL_MS;
    }
    return Math.min(raw, MAX_MIN_SYNC_INTERVAL_MS);
  }

  /**
   * Steam blocks anonymous server-side calls to the modern
   * `/inventory/{steamId}/{app}/{context}` endpoint with 401/403 and rate
   * limits aggressively (verified live: datacenter IPs get 429 after a couple
   * of requests). The legacy profile endpoint still works, so try it first
   * and fall back to the paginated endpoint only if the legacy attempt fails
   * for a non-definitive reason. A "profile is private" answer from either
   * endpoint is definitive and surfaces as STEAM_INVENTORY_PRIVATE.
   */
  private async fetchSteamInventory(
    steamId: string,
  ): Promise<FetchSteamInventoryResult> {
    let legacyError: unknown;
    try {
      return await this.fetchLegacyInventory(steamId);
    } catch (err) {
      if (err instanceof AppError && err.code === "STEAM_INVENTORY_PRIVATE") {
        throw err;
      }
      legacyError = err;
      // A legacy payload shape mismatch is an expected healthy path (e.g. a
      // redirect served the modern payload): fall back quietly. Real failures
      // (network, 5xx, rate limit) are worth a warning.
      const isShapeMismatch =
        err instanceof AppError &&
        (err.details as { reason?: unknown } | undefined)?.reason ===
          "legacy_payload_shape_mismatch";
      if (!isShapeMismatch) {
        logger.warn(
          { steamId, err: describeErrorForLog(err) },
          "Legacy Steam inventory fetch failed; falling back to paginated endpoint",
        );
      }
    }

    try {
      return await this.fetchPaginatedInventory(steamId);
    } catch (fallbackErr) {
      // Both endpoints refused anonymous access — in practice this means the
      // profile or its inventory is private (Steam answers 401/403 for that).
      // A single denial with the other endpoint failing differently (e.g.
      // rate limited) is NOT enough to blame privacy: surface the real error.
      if (
        isSteamAccessDeniedError(legacyError) &&
        isSteamAccessDeniedError(fallbackErr)
      ) {
        throw new AppError(
          "STEAM_INVENTORY_PRIVATE",
          "Steam profile or inventory is private. Set inventory visibility to Public in Steam privacy settings and retry sync.",
          403,
          {
            legacy: describeErrorForLog(legacyError),
            fallback: describeErrorForLog(fallbackErr),
          },
        );
      }
      throw fallbackErr;
    }
  }

  private async fetchLegacyInventory(
    steamId: string,
  ): Promise<FetchSteamInventoryResult> {
    const appId = process.env.STEAM_INVENTORY_APP_ID?.trim() || DEFAULT_APP_ID;
    const contextId =
      process.env.STEAM_INVENTORY_CONTEXT_ID?.trim() || DEFAULT_CONTEXT_ID;
    const upstreamPath = `/profiles/${steamId}/inventory/json/${appId}/${contextId}`;

    const url = new URL(`${steamCommunityBaseUrl()}${upstreamPath}/`);
    url.searchParams.set("l", "english");
    url.searchParams.set("count", "5000");

    const payload = await this.fetchSteamJson<SteamLegacyInventoryResponse>({
      url,
      upstreamPath,
    });

    if (payload.success === false || (!payload.success && typeof payload.Error === "string" && payload.Error.trim() !== "")) {
      if (/private/i.test(payload.Error ?? "")) {
        throw new AppError(
          "STEAM_INVENTORY_PRIVATE",
          "Steam profile or inventory is private. Set inventory visibility to Public in Steam privacy settings and retry sync.",
          403,
          {
            source: "steam_access_denied" satisfies SyncFetchFailureSource,
            upstreamPath,
            steamError: payload.Error ?? null,
          },
        );
      }
      throw new AppError(
        "STEAM_INVENTORY_FETCH_FAILED",
        "Steam legacy inventory endpoint returned an unsuccessful payload",
        502,
        {
          source: "steam_payload_unsuccessful" satisfies SyncFetchFailureSource,
          upstreamPath,
          steamError: payload.Error ?? null,
        },
      );
    }

    if (payload.rgInventory === undefined) {
      // Not a legacy payload shape (e.g. someone redirected us) — let the
      // orchestrator fall back to the paginated endpoint.
      throw new AppError(
        "STEAM_INVENTORY_FETCH_FAILED",
        "Steam legacy inventory payload had an unexpected shape",
        502,
        {
          source: "steam_payload_unsuccessful" satisfies SyncFetchFailureSource,
          upstreamPath,
          reason: "legacy_payload_shape_mismatch",
        },
      );
    }

    const items: NormalizedInventoryItem[] = [];
    let assetsMissingDescription = 0;
    let skippedMissingMarketHash = 0;
    const descriptions = new Map<string, SteamInventoryDescription>();
    for (const desc of Object.values(payload.rgDescriptions ?? {})) {
      descriptions.set(`${desc.classid}_${desc.instanceid}`, desc);
    }
    const assets = Object.values(payload.rgInventory);
    for (const asset of assets) {
      const desc = descriptions.get(`${asset.classid}_${asset.instanceid}`);
      if (!desc) {
        assetsMissingDescription += 1;
      }
      const normalized = normalizeInventoryItem(
        steamId,
        { assetid: asset.id, classid: asset.classid, instanceid: asset.instanceid },
        desc,
      );
      if (normalized) {
        items.push(normalized);
        continue;
      }
      if (desc && !desc.market_hash_name?.trim()) {
        skippedMissingMarketHash += 1;
      }
    }

    return {
      items,
      diagnostics: {
        endpoint: "legacy",
        pagesFetched: 1,
        totalInventoryCount: payload.total_inventory_count ?? assets.length,
        totalAssets: assets.length,
        totalDescriptions: descriptions.size,
        normalizedItems: items.length,
        assetsMissingDescription,
        skippedMissingMarketHash,
      },
    };
  }

  private async fetchPaginatedInventory(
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

      const url = new URL(
        `${steamCommunityBaseUrl()}/inventory/${steamId}/${appId}/${contextId}`,
      );
      url.searchParams.set("l", "english");
      url.searchParams.set("count", String(count));
      if (startAssetId) {
        url.searchParams.set("start_assetid", startAssetId);
      }

      const payload = await this.fetchSteamJson<SteamInventoryResponse>({
        url,
        upstreamPath: `/inventory/${steamId}/${appId}/${contextId}`,
      });
      pagesFetched += 1;
      totalAssets += payload.assets?.length ?? 0;
      totalDescriptions += payload.descriptions?.length ?? 0;
      totalInventoryCount = Math.max(totalInventoryCount, payload.total_inventory_count ?? 0);

      if (payload.success !== 1) {
        throw new AppError(
          "STEAM_INVENTORY_FETCH_FAILED",
          "Steam inventory endpoint returned unsuccessful payload",
          502,
          {
            source: "steam_payload_unsuccessful" satisfies SyncFetchFailureSource,
            upstreamPath: `/inventory/${steamId}/${appId}/${contextId}`,
            steamSuccess: payload.success ?? null,
          },
        );
      }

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
        endpoint: "paginated",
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

  /**
   * GET a Steam community endpoint with browser-like headers, mapping every
   * failure mode to a typed AppError. Retries once on 429, but only when the
   * requested Retry-After fits inside the in-request wait cap: when Steam
   * asks to back off for longer, retrying inside that window would only burn
   * the second attempt into the same 429. Persistent rate limiting surfaces
   * as STEAM_INVENTORY_RATE_LIMITED with the observed retryAfterMs attached.
   */
  private async fetchSteamJson<TPayload>(input: {
    url: URL;
    upstreamPath: string;
  }): Promise<TPayload> {
    let lastRateLimitDetails:
      | { retryAfterMs?: unknown }
      | undefined = undefined;
    for (let attempt = 1; attempt <= RATE_LIMIT_RETRY_MAX_ATTEMPTS; attempt += 1) {
      try {
        return await this.fetchSteamJsonOnce<TPayload>(input);
      } catch (err) {
        const isRateLimit =
          err instanceof AppError &&
          (err.details as { source?: unknown } | undefined)?.source ===
            "steam_rate_limited";
        if (!isRateLimit) {
          throw err;
        }
        lastRateLimitDetails = err.details as { retryAfterMs?: unknown };
        const retryAfterMs = lastRateLimitDetails.retryAfterMs;
        if (attempt === RATE_LIMIT_RETRY_MAX_ATTEMPTS) {
          break;
        }
        if (
          typeof retryAfterMs === "number" &&
          retryAfterMs > RATE_LIMIT_RETRY_MAX_MS
        ) {
          // Steam wants a back-off longer than we can wait inside a single
          // request — fall through to the rate-limit error immediately.
          break;
        }
        const waitMs =
          typeof retryAfterMs === "number"
            ? Math.min(Math.max(retryAfterMs, 500), RATE_LIMIT_RETRY_MAX_MS)
            : RATE_LIMIT_RETRY_BASE_MS;
        logger.warn(
          { upstreamPath: input.upstreamPath, waitMs, attempt },
          "Steam inventory request rate limited; retrying",
        );
        await new Promise((resolve) => setTimeout(resolve, waitMs));
      }
    }
    const observedRetryAfterMs = lastRateLimitDetails?.retryAfterMs;
    throw new AppError(
      "STEAM_INVENTORY_RATE_LIMITED",
      "Steam is rate limiting inventory requests from the server. Please retry in a minute.",
      503,
      {
        upstreamPath: input.upstreamPath,
        ...(typeof observedRetryAfterMs === "number"
          ? { retryAfterMs: observedRetryAfterMs }
          : {}),
      },
    );
  }

  private async fetchSteamJsonOnce<TPayload>(input: {
    url: URL;
    upstreamPath: string;
  }): Promise<TPayload> {
    const controller = new AbortController();
    const timeout = setTimeout(() => controller.abort(), FETCH_TIMEOUT_MS);
    try {
      const response = (await globalThis.fetch(input.url, {
        method: "GET",
        headers: STEAM_BROWSER_LIKE_HEADERS,
        signal: controller.signal,
      })) as FetchHttpResponse;

      if (response.status === 429) {
        const retryAfterRaw = response.headers?.get?.("retry-after") ?? null;
        const retryAfterSeconds = Number(retryAfterRaw);
        throw new AppError(
          "STEAM_INVENTORY_RATE_LIMITED",
          "Steam rate limited the inventory request",
          503,
          {
            source: "steam_rate_limited" satisfies SyncFetchFailureSource,
            upstreamPath: input.upstreamPath,
            retryAfterMs:
              Number.isFinite(retryAfterSeconds) && retryAfterSeconds >= 0
                ? retryAfterSeconds * 1000
                : null,
          },
        );
      }

      if (response.status === 401 || response.status === 403) {
        throw new AppError(
          "STEAM_INVENTORY_FETCH_FAILED",
          `Steam refused access to the inventory endpoint (status ${response.status})`,
          502,
          {
            source: "steam_access_denied" satisfies SyncFetchFailureSource,
            upstreamStatus: response.status,
            upstreamPath: input.upstreamPath,
          },
        );
      }

      if (response.status >= 400) {
        throw new AppError(
          "STEAM_INVENTORY_FETCH_FAILED",
          `Steam inventory request failed with status ${response.status}`,
          502,
          {
            source: "steam_upstream_http" satisfies SyncFetchFailureSource,
            upstreamStatus: response.status,
            upstreamStatusText: response.statusText ?? null,
            upstreamPath: input.upstreamPath,
          },
        );
      }

      let payload: TPayload;
      try {
        payload = (await response.json()) as TPayload;
      } catch (err) {
        throw new AppError(
          "STEAM_INVENTORY_FETCH_FAILED",
          "Steam inventory endpoint returned an invalid JSON payload",
          502,
          {
            source: "steam_payload_invalid_json" satisfies SyncFetchFailureSource,
            upstreamPath: input.upstreamPath,
            reason: err instanceof Error ? err.message : String(err),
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
          upstreamPath: input.upstreamPath,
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
          // Expose the internal id so the UI can list this item for sale.
          item.itemId = existing.id;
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

        const inserted = await tx
          .insert(itemsTable)
          .values({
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
          })
          .returning({ id: itemsTable.id });
        item.itemId = inserted[0]?.id ?? 0;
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
