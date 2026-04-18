import { Router } from "express";
import { steamAuthService } from "../../modules/auth/steam-auth.service.js";
import { requireAuth } from "../../middleware/auth.js";
import { strictRateLimit } from "../../middleware/rate-limit.js";
import { db } from "@workspace/db";
import { usersTable } from "@workspace/db/schema";
import { eq } from "drizzle-orm";
import { NotFoundError } from "../../core/errors.js";

const router = Router();

function getFrontendBaseUrl(): string {
  return (process.env.FRONTEND_URL ?? "http://localhost:5173").replace(/\/$/, "");
}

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
      res.redirect(
        302,
        `${getFrontendBaseUrl()}/auth?error=${encodeURIComponent("AUTH_FAILED")}`,
      );
      return;
    }

    const steamId = steamAuthService.extractSteamId(claimedId);

    if (!steamId) {
      res.redirect(
        302,
        `${getFrontendBaseUrl()}/auth?error=${encodeURIComponent("AUTH_FAILED")}`,
      );
      return;
    }

    const user = await steamAuthService.findOrCreateUser(steamId);
    const token = steamAuthService.issueToken(user!);

    res.redirect(
      302,
      `${getFrontendBaseUrl()}/auth?token=${encodeURIComponent(token)}`,
    );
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
      tradeUrl: user.tradeUrl,
      email: user.email,
    });
  } catch (err) {
    next(err);
  }
});

router.post("/logout", requireAuth, (_req, res) => {
  res.json({ success: true, message: "Logged out" });
});

export default router;
