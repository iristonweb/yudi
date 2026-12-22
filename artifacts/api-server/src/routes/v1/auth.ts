import {
  Router,
  type NextFunction,
  type Request,
  type Response,
} from "express";
import { randomUUID } from "node:crypto";
import { steamAuthService } from "../../modules/auth/steam-auth.service.js";
import { requireAuth } from "../../middleware/auth.js";
import { isAdminUser } from "../../middleware/admin.js";
import { strictRateLimit } from "../../middleware/rate-limit.js";
import { db } from "@workspace/db";
import { usersTable } from "@workspace/db/schema";
import { eq } from "drizzle-orm";
import { AppError, NotFoundError } from "../../core/errors.js";
import { getPublicRequestOrigin } from "../../core/request-origin.js";
import { logger } from "../../lib/logger.js";
import {
  getSessionCookieDomain,
  getSessionCookieName,
  getSessionCsrfCookieName,
  getSessionSameSite,
  getSessionTtlSeconds,
  shouldUseSecureCookies,
} from "../../modules/auth/session-cookie.js";
import { emailVerificationService } from "../../modules/auth/email-verification.service.js";
import { notificationService } from "../../modules/notifications/notification.service.js";
import { twoFactorService } from "../../modules/security/two-factor.service.js";

const router = Router();

function getFrontendBaseUrl(): string {
  const raw = process.env.FRONTEND_URL?.trim();
  if (!raw) {
    throw new AppError(
      "FRONTEND_URL_NOT_CONFIGURED",
      "FRONTEND_URL must be configured for Steam authentication redirects",
      500,
    );
  }
  const base = raw;
  return base.replace(/\/$/, "");
}

/**
 * Stable public API base URL for OpenID return_to/realm.
 *
 * Steam requires openid.return_to to match EXACTLY the value signed at login start.
 * Deriving it from request headers is unstable on Vercel because the deployment
 * hostname changes on every deploy, which breaks signature verification.
 * Prefer the pinned API_PUBLIC_URL environment variable; fall back to request origin.
 */
function getApiBaseUrl(req: Request): string {
  const raw = process.env.API_PUBLIC_URL?.trim();
  if (raw) {
    return raw.replace(/\/+$/, "");
  }
  const { protocol, host } = getPublicRequestOrigin(req);
  return `${protocol}://${host}`;
}

const PG_SQLSTATE = /^[0-9A-Z]{5}$/;

/** Walk `cause` chain (Drizzle/pg often nest the driver error). */
function collectErrorChain(err: unknown, maxDepth = 10): unknown[] {
  const out: unknown[] = [];
  let cur: unknown = err;
  let depth = 0;
  const seen = new Set<unknown>();
  while (cur != null && depth < maxDepth) {
    if (seen.has(cur)) break;
    seen.add(cur);
    out.push(cur);
    depth += 1;
    if (!cur || typeof cur !== "object") break;
    const c = (cur as { cause?: unknown }).cause;
    if (c === undefined) break;
    cur = c;
  }
  return out;
}

/** Postgres / pg / network errors from findOrCreateUser — surface a clearer UI code. */
function isLikelyDatabaseError(err: unknown): boolean {
  for (const e of collectErrorChain(err)) {
    if (!e || typeof e !== "object") continue;
    const rec = e as Record<string, unknown>;
    const code = rec.code;
    if (typeof code === "string") {
      if (PG_SQLSTATE.test(code)) return true;
      if (
        ["ECONNREFUSED", "ETIMEDOUT", "ENOTFOUND", "ECONNRESET"].includes(code)
      ) {
        return true;
      }
    }
    const severity = rec.severity;
    if (typeof severity === "string" && /ERROR|FATAL|PANIC/i.test(severity)) {
      return true;
    }
    const msg = e instanceof Error ? e.message : String(e);
    if (
      /ssl|certificate|self-signed|TLS|ECONNREFUSED|timeout|connection terminated|password authentication failed|relation .* does not exist|duplicate key|violates .* constraint|deadlock|could not connect|server closed the connection|pg_hba|postgres/i.test(
        msg,
      )
    ) {
      return true;
    }
  }
  return false;
}

function firstPgErrorCode(err: unknown): string | undefined {
  for (const e of collectErrorChain(err)) {
    if (!e || typeof e !== "object") continue;
    const code = (e as Record<string, unknown>).code;
    if (typeof code === "string" && PG_SQLSTATE.test(code)) return code;
  }
  return undefined;
}

function steamCallbackErrorLogFields(err: unknown): Record<string, unknown> {
  const base: Record<string, unknown> = {
    message: err instanceof Error ? err.message : String(err),
    name: err instanceof Error ? err.name : undefined,
    pgCode: firstPgErrorCode(err),
    errorChain: collectErrorChain(err).map((e) =>
      e instanceof Error ? e.message : String(e),
    ),
  };
  if (err instanceof Error && err.stack && process.env.NODE_ENV !== "production") {
    base.stack = err.stack;
  }
  if (
    err &&
    typeof err === "object" &&
    "code" in err &&
    (err as { code?: unknown }).code !== undefined
  ) {
    base.code = String((err as { code: unknown }).code);
  }
  return base;
}

function requestIdFrom(req: Request): string | undefined {
  const raw = req.headers["x-request-id"];
  if (typeof raw === "string" && raw.trim()) return raw;
  if (Array.isArray(raw) && raw[0]?.trim()) return raw[0];
  return undefined;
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
    clearSessionCookie(res);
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
    const csrfToken = randomUUID();
    res.cookie(getSessionCookieName(), token, {
      httpOnly: true,
      secure: shouldUseSecureCookies(),
      sameSite: getSessionSameSite(),
      domain: getSessionCookieDomain(),
      path: "/",
      maxAge: getSessionTtlSeconds() * 1000,
    });
    res.cookie(getSessionCsrfCookieName(), csrfToken, {
      httpOnly: false,
      secure: shouldUseSecureCookies(),
      sameSite: getSessionSameSite(),
      domain: getSessionCookieDomain(),
      path: "/",
      maxAge: getSessionTtlSeconds() * 1000,
    });
    res.redirect(302, `${getFrontendBaseUrl()}/auth`);
  } catch (redirErr) {
    next(redirErr instanceof Error ? redirErr : new Error(String(redirErr)));
  }
}

router.get("/steam/url", strictRateLimit, (req, res, next) => {
  const returnUrl = `${getApiBaseUrl(req)}/api/v1/auth/steam/callback`;
  try {
    getFrontendBaseUrl();
    const url = steamAuthService.getAuthUrl(returnUrl);
    logger.info(
      {
        apiBaseUrlFromEnv: Boolean(process.env.API_PUBLIC_URL?.trim()),
      },
      "Steam auth URL built",
    );
    res.json({ url });
  } catch (err) {
    logger.warn({ err, returnUrl }, "Steam auth URL build failed");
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

      const verifyResult = await steamAuthService.verifyOpenIdAssertion(req);
      if (!verifyResult.ok) {
        safeSteamAuthRedirectError(
          res,
          next,
          // Steam answered is_valid:false — the assertion signature was rejected.
          // Surface a dedicated code so frontend can show a precise message
          // instead of a generic AUTH_FAILED (signature "not readable").
          verifyResult.reason === "transport"
            ? "STEAM_VERIFY_FAILED"
            : "STEAM_SIGNATURE_INVALID",
        );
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
            ...steamCallbackErrorLogFields(err),
            requestId: requestIdFrom(req),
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
      emailVerified: user.emailVerified,
      twoFactorEnabled: user.twoFactorEnabled,
      isAdmin: isAdminUser(user.id, user.steamId),
    });
  } catch (err) {
    next(err);
  }
});

router.post("/email/request-verification", requireAuth, strictRateLimit, async (req, res, next) => {
  try {
    const body = req.body as Record<string, unknown>;
    const email = typeof body.email === "string" ? body.email.trim().toLowerCase() : "";
    if (!email || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) {
      throw new AppError("INVALID_EMAIL", "A valid email is required", 422);
    }
    const { code, expiresAt } = await emailVerificationService.requestCode(
      req.user!.userId,
      email,
    );
    await notificationService.notifyEmail({
      userId: req.user!.userId,
      to: email,
      title: "Email verification code",
      message: `Your verification code is ${code}. It expires in 10 minutes.`,
    });
    res.status(201).json({
      status: "sent",
      expiresAt: new Date(expiresAt).toISOString(),
    });
  } catch (err) {
    next(err);
  }
});

router.post("/email/verify", requireAuth, strictRateLimit, async (req, res, next) => {
  try {
    const body = req.body as Record<string, unknown>;
    const email = typeof body.email === "string" ? body.email.trim().toLowerCase() : "";
    const code = typeof body.code === "string" ? body.code.trim() : "";
    if (!email || !code) {
      throw new AppError("INVALID_VERIFICATION_PAYLOAD", "email and code are required", 422);
    }
    const verified = await emailVerificationService.verifyCode(
      req.user!.userId,
      email,
      code,
    );
    if (!verified) {
      throw new AppError("INVALID_VERIFICATION_CODE", "Code is invalid or expired", 422);
    }
    const [updated] = await db
      .update(usersTable)
      .set({
        email,
        emailVerified: true,
        updatedAt: new Date(),
      })
      .where(eq(usersTable.id, req.user!.userId))
      .returning();
    await notificationService.notify({
      userId: req.user!.userId,
      title: "Email verified",
      message: "Your email was successfully verified and linked to your account.",
    });
    res.json({
      success: true,
      email: updated?.email ?? email,
      emailVerified: true,
    });
  } catch (err) {
    next(err);
  }
});

router.post("/2fa/challenge", requireAuth, strictRateLimit, async (req, res, next) => {
  try {
    const body = req.body as Record<string, unknown>;
    const enabled = body.enabled;
    if (typeof enabled === "boolean") {
      await twoFactorService.setEnabled(req.user!.userId, enabled);
      await notificationService.notify({
        userId: req.user!.userId,
        title: enabled ? "2FA enabled" : "2FA disabled",
        message: enabled
          ? "Two-factor auth is now required for sensitive actions."
          : "Two-factor auth has been disabled.",
      });
      res.json({ enabled });
      return;
    }

    if (!(await twoFactorService.isEnabled(req.user!.userId))) {
      throw new AppError("TWO_FACTOR_DISABLED", "2FA is not enabled", 409);
    }
    const challenge = await twoFactorService.createChallenge(req.user!.userId);
    await notificationService.notifyEmail({
      userId: req.user!.userId,
      title: "2FA challenge",
      message: `Your 2FA code is ${challenge.code}. It expires in 5 minutes.`,
    });
    res.json({
      status: "sent",
      expiresAt: new Date(challenge.expiresAt).toISOString(),
    });
  } catch (err) {
    next(err);
  }
});

router.post("/logout", (_req, res) => {
  clearSessionCookie(res);
  res.json({ success: true, message: "Logged out" });
});

function clearSessionCookie(res: Response): void {
  res.clearCookie(getSessionCookieName(), {
    httpOnly: true,
    secure: shouldUseSecureCookies(),
    sameSite: getSessionSameSite(),
    domain: getSessionCookieDomain(),
    path: "/",
  });
  res.clearCookie(getSessionCsrfCookieName(), {
    httpOnly: false,
    secure: shouldUseSecureCookies(),
    sameSite: getSessionSameSite(),
    domain: getSessionCookieDomain(),
    path: "/",
  });
}

export default router;
