import {
  Router,
  type NextFunction,
  type Request,
  type Response,
} from "express";
import { steamAuthService } from "../../modules/auth/steam-auth.service.js";
import { requireAuth } from "../../middleware/auth.js";
import { strictRateLimit } from "../../middleware/rate-limit.js";
import { db } from "@workspace/db";
import { usersTable } from "@workspace/db/schema";
import { eq } from "drizzle-orm";
import { AppError, NotFoundError } from "../../core/errors.js";
import { getPublicRequestOrigin } from "../../core/request-origin.js";
import { logger } from "../../lib/logger.js";

const router = Router();

function getFrontendBaseUrl(): string {
  const raw = process.env.FRONTEND_URL?.trim();
  const base =
    raw && raw.length > 0 ? raw : "http://localhost:5174";
  return base.replace(/\/$/, "");
}

/** Express may surface duplicate query keys as string[]. */
/** Postgres / pg / network errors from findOrCreateUser — surface a clearer UI code. */
function isLikelyDatabaseError(err: unknown): boolean {
  if (!err || typeof err !== "object") return false;
  const e = err as Record<string, unknown>;
  const code = e.code;
  if (typeof code === "string") {
    if (/^[0-9A-Z]{5}$/.test(code)) return true;
    if (
      ["ECONNREFUSED", "ETIMEDOUT", "ENOTFOUND", "ECONNRESET"].includes(code)
    ) {
      return true;
    }
  }
  const msg = err instanceof Error ? err.message : String(err);
  if (
    /ssl|certificate|self-signed|TLS|ECONNREFUSED|timeout|connection terminated|password authentication failed/i.test(
      msg,
    )
  ) {
    return true;
  }
  return false;
}

function firstQueryString(query: Request["query"], key: string): string | undefined {
  const raw = query[key];
  if (raw === undefined) return undefined;
  if (Array.isArray(raw)) {
    const first = raw[0];
    return first === undefined || first === null ? undefined : String(first);
  }
  if (typeof raw === "object" && raw !== null) return undefined;
  return String(raw);
}

function safeSteamAuthRedirectError(
  res: Response,
  next: NextFunction,
  code: string,
  cause?: unknown,
): void {
  if (res.headersSent) {
    if (cause !== undefined) {
      next(cause instanceof Error ? cause : new Error(String(cause)));
    }
    return;
  }
  try {
    res.redirect(
      302,
      `${getFrontendBaseUrl()}/auth?error=${encodeURIComponent(code)}`,
    );
  } catch (redirErr) {
    next(redirErr instanceof Error ? redirErr : new Error(String(redirErr)));
  }
}

function safeSteamAuthRedirectSuccess(
  res: Response,
  next: NextFunction,
  token: string,
): void {
  if (res.headersSent) {
    next(new Error("Headers already sent before Steam success redirect"));
    return;
  }
  try {
    res.redirect(
      302,
      `${getFrontendBaseUrl()}/auth?token=${encodeURIComponent(token)}`,
    );
  } catch (redirErr) {
    next(redirErr instanceof Error ? redirErr : new Error(String(redirErr)));
  }
}

router.get("/steam/url", strictRateLimit, (req, res, next) => {
  const { protocol, host } = getPublicRequestOrigin(req);
  const returnUrl = `${protocol}://${host}/api/v1/auth/steam/callback`;
  try {
    const url = steamAuthService.getAuthUrl(returnUrl);
    res.json({ url });
  } catch (err) {
    logger.warn({ err, protocol, host }, "Steam auth URL build failed");
    next(
      new AppError(
        "INVALID_RETURN_URL",
        "Could not build Steam OAuth return URL",
        400,
      ),
    );
  }
});

router.get("/steam/callback", strictRateLimit, (req, res, next) => {
  void (async () => {
    try {
      const mode = firstQueryString(req.query, "openid.mode");

      if (mode !== "id_res") {
        safeSteamAuthRedirectError(res, next, "AUTH_FAILED");
        return;
      }

      const verified = await steamAuthService.verifyOpenIdAssertion(req);
      if (!verified) {
        safeSteamAuthRedirectError(res, next, "AUTH_FAILED");
        return;
      }

      const claimedId = firstQueryString(req.query, "openid.claimed_id");
      if (!claimedId) {
        safeSteamAuthRedirectError(res, next, "AUTH_FAILED");
        return;
      }

      const steamId = steamAuthService.extractSteamId(claimedId);

      if (!steamId) {
        safeSteamAuthRedirectError(res, next, "AUTH_FAILED");
        return;
      }

      if (!process.env.DATABASE_URL?.trim()) {
        logger.error("Steam callback: DATABASE_URL is not set");
        safeSteamAuthRedirectError(res, next, "DB_NOT_CONFIGURED");
        return;
      }

      const user = await steamAuthService.findOrCreateUser(steamId);
      if (!user) {
        logger.error({ steamId }, "findOrCreateUser returned no user");
        safeSteamAuthRedirectError(res, next, "AUTH_FAILED");
        return;
      }

      const token = steamAuthService.issueToken(user);

      safeSteamAuthRedirectSuccess(res, next, token);
    } catch (err) {
      const redirectCode = isLikelyDatabaseError(err)
        ? "DATABASE_ERROR"
        : "CALLBACK_FAILED";
      try {
        logger.error(
          {
            message: err instanceof Error ? err.message : String(err),
            name: err instanceof Error ? err.name : undefined,
            ...(err &&
            typeof err === "object" &&
            "code" in err &&
            (err as { code?: unknown }).code !== undefined
              ? { code: String((err as { code: unknown }).code) }
              : {}),
          },
          "Steam callback failed",
        );
      } catch {
        // avoid throwing from logger (would bypass redirect and yield 500)
      }
      safeSteamAuthRedirectError(res, next, redirectCode, err);
    }
  })().catch(next);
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
