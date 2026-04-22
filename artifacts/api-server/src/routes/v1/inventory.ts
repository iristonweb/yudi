import { Router } from "express";
import { requireAuth } from "../../middleware/auth.js";
import { defaultRateLimit } from "../../middleware/rate-limit.js";
import { ForbiddenError } from "../../core/errors.js";
import { steamInventorySyncService } from "../../modules/inventory/steam-inventory-sync.service.js";

const router = Router();

router.get("/:steamId", requireAuth, defaultRateLimit, async (req, res, next) => {
  try {
    const { steamId } = req.params;
    if (req.user?.steamId !== steamId) {
      throw new ForbiddenError("You can only sync your own Steam inventory");
    }

    const synced = await steamInventorySyncService.syncUserInventory({
      steamId,
      userId: req.user.userId,
      refresh: req.query.refresh,
    });

    res.json({
      items: synced.items,
      totalCount: synced.totalCount,
      cached: synced.cached,
      cachedAt: synced.cachedAt,
    });
  } catch (err) {
    next(err);
  }
});

export default router;
