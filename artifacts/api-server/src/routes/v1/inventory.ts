import { Router } from "express";
import { requireAuth } from "../../middleware/auth.js";
import { defaultRateLimit } from "../../middleware/rate-limit.js";
import { AppError, ForbiddenError, ValidationError } from "../../core/errors.js";
import { steamInventorySyncService } from "../../modules/inventory/steam-inventory-sync.service.js";

const router = Router();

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
      if (err instanceof AppError && err.code === "STEAM_INVENTORY_FETCH_FAILED") {
        throw new AppError(
          err.code,
          "Steam inventory sync failed. Check inventory visibility and try again.",
          err.statusCode,
          {
            ...(err.details ?? {}),
            hint: "Set Steam inventory visibility to Public and retry sync.",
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
