import { Router } from "express";
import { steamAuthService } from "../../modules/auth/steam-auth.service";
import { requireAuth } from "../../middleware/auth";
import { strictRateLimit } from "../../middleware/rate-limit";
import { db } from "@workspace/db";
import { usersTable } from "@workspace/db/schema";
import { eq } from "drizzle-orm";
import { NotFoundError } from "../../core/errors";

const router = Router();

router.get("/steam/url", strictRateLimit, (req, res) => {
  const protocol = req.headers["x-forwarded-proto"] ?? req.protocol;
  const host = req.headers.host ?? "localhost";
  const returnUrl = `${protocol}://${host}/api/v1/auth/steam/callback`;
  const url = steamAuthService.getAuthUrl(returnUrl);
  res.json({ url });
});

router.get("/steam/callback", strictRateLimit, async (req, res, next) => {
  try {
    const claimedId = req.query["openid.claimed_id"];
    const mode = req.query["openid.mode"];

    if (mode !== "id_res" || typeof claimedId !== "string") {
      res.status(401).json({ error: "Steam auth failed", code: "AUTH_FAILED" });
      return;
    }

    const steamId = steamAuthService.extractSteamId(claimedId);

    if (!steamId) {
      res.status(401).json({ error: "Invalid Steam ID", code: "AUTH_FAILED" });
      return;
    }

    const user = await steamAuthService.findOrCreateUser(steamId);
    const token = steamAuthService.issueToken(user!);

    res.json({
      token,
      user: {
        id: user?.id,
        steamId: user?.steamId,
        displayName: user?.displayName,
        avatarUrl: user?.avatarUrl,
        trustScore: user?.trustScore,
        kycStatus: user?.kycStatus,
        isActive: user?.isActive,
        createdAt: user?.createdAt,
      },
    });
  } catch (err) {
    next(err);
  }
});

router.get("/me", requireAuth, async (req, res, next) => {
  try {
    const user = await db.query.usersTable.findFirst({
      where: eq(usersTable.id, req.user!.userId),
    });

    if (!user) {
      throw new NotFoundError("User");
    }

    res.json({
      id: user.id,
      steamId: user.steamId,
      displayName: user.displayName,
      avatarUrl: user.avatarUrl,
      trustScore: user.trustScore,
      kycStatus: user.kycStatus,
      isActive: user.isActive,
      createdAt: user.createdAt,
    });
  } catch (err) {
    next(err);
  }
});

router.post("/logout", requireAuth, (_req, res) => {
  res.json({ success: true, message: "Logged out" });
});

export default router;
