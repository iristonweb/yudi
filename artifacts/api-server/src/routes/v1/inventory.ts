import { Router } from "express";
import { requireAuth } from "../../middleware/auth.js";
import { defaultRateLimit } from "../../middleware/rate-limit.js";

const router = Router();

router.get("/:steamId", requireAuth, defaultRateLimit, async (req, res, next) => {
  try {
    const { steamId } = req.params;

    res.json({
      items: [],
      totalCount: 0,
      cached: false,
      cachedAt: null,
      note: "Steam inventory sync — Phase 2 implementation. Requires steam-tradeoffer-manager integration.",
      steamId,
    });
  } catch (err) {
    next(err);
  }
});

export default router;
