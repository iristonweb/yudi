import { Router } from "express";
import { requireAuth } from "../../middleware/auth.js";
import { defaultRateLimit } from "../../middleware/rate-limit.js";
import { AppError, ForbiddenError, ValidationError } from "../../core/errors.js";
import { steamInventorySyncService } from "../../modules/inventory/steam-inventory-sync.service.js";
import { logger } from "../../lib/logger.js";
import { botInventorySyncService } from "../../modules/inventory/bot-inventory-sync.service.js";

const router = Router();

router.post("/bots/sync", requireAuth, defaultRateLimit, async (req, res, next) => {
  try {
    const result = await botInventorySyncService.syncBots();
    res.status(201).json(result);
  } catch (err) {
    next(err);
  }
});

function requestIdFrom(req: { headers: Record<string, unknown> }): string | null {
  const raw = req.headers["x-request-id"];
  if (typeof raw !== "string") return null;
  const trimmed = raw.trim();
  return trimmed ? trimmed : null;
}

function steamSyncMessageFromSource(source: unknown): string {
  if (source === "steam_timeout") {
    return "Steam inventory sync timed out. Please retry in a few seconds.";
  }
  if (source === "steam_rate_limited") {
    return "Steam is rate limiting sync requests from the server. Please retry in a minute.";
  }
  if (source === "steam_access_denied") {
    return "Steam refused access to the inventory endpoint. Your profile or inventory may be private.";
  }
  if (source === "steam_upstream_http") {
    return "Steam inventory endpoint is unavailable right now. Please retry shortly.";
  }
  if (source === "steam_payload_invalid_json") {
    return "Steam inventory returned an invalid response. Please retry shortly.";
  }
  return "Steam inventory sync failed. Check inventory visibility and try again.";
}

const INVENTORY_SYNC_HINT =
  "Open Steam → Settings → Privacy → Inventory: Public, then press Sync again.";

router.get("/:steamId", requireAuth, defaultRateLimit, async (req, res, next) => {
  try {
    const { steamId } = req.params;
    if (!/^\d{5,20}$/.test(steamId)) {
      throw new ValidationError("steamId must be a valid Steam ID");
    }
    if (!req.user?.steamId) {
      throw new ForbiddenError("Session is missing Steam identity");
    }
    if (req.user?.steamId !== steamId) {
      throw new ForbiddenError("Steam ID does not match your active session");
    }

    let synced: Awaited<ReturnType<typeof steamInventorySyncService.syncUserInventory>>;
    try {
      synced = await steamInventorySyncService.syncUserInventory({
        steamId,
        userId: req.user.userId,
        refresh: req.query.refresh,
      });
    } catch (err) {
      if (
        err instanceof AppError &&
        (err.code === "STEAM_INVENTORY_FETCH_FAILED" ||
          err.code === "STEAM_INVENTORY_PRIVATE" ||
          err.code === "STEAM_INVENTORY_RATE_LIMITED")
      ) {
        const requestId = requestIdFrom(req);
        logger.warn(
          {
            requestId,
            steamId,
            userId: req.user?.userId,
            code: err.code,
            steamSyncErrorDetails: err.details ?? null,
          },
          "Steam inventory sync failed",
        );
        // Private inventory is the #1 user-fixable cause of "my skins do not
        // show up": Steam answers 403/401 to anonymous requests for it, so
        // the message must say exactly what to change in Steam settings.
        const isPrivateInventory = err.code === "STEAM_INVENTORY_PRIVATE";
        const isRateLimited = err.code === "STEAM_INVENTORY_RATE_LIMITED";
        const message = isPrivateInventory
          ? "Steam inventory is private. Set inventory visibility to Public in Steam privacy settings and retry sync."
          : isRateLimited
            ? steamSyncMessageFromSource("steam_rate_limited")
            : steamSyncMessageFromSource(
                (err.details as { source?: unknown } | undefined)?.source,
              );
        throw new AppError(
          isPrivateInventory ? "STEAM_INVENTORY_PRIVATE" : err.code,
          message,
          isPrivateInventory ? 403 : err.statusCode,
          {
            ...(err.details ?? {}),
            hint: isPrivateInventory
              ? INVENTORY_SYNC_HINT
              : isRateLimited
                ? "Wait ~60 seconds and press Sync again."
                : "Set Steam inventory visibility to Public and retry sync.",
            requestId,
          },
        );
      }
      throw err;
    }

    res.json({
      items: synced.items,
      totalCount: synced.totalCount,
      cached: synced.cached,
      cachedAt: synced.cachedAt,
      syncStatus: synced.syncStatus,
      syncWarning: synced.syncWarning,
      diagnostics: synced.diagnostics,
      upsertSummary: synced.upsertSummary,
    });
  } catch (err) {
    next(err);
  }
});

export default router;
