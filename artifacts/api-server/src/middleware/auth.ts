import { type Request, type Response, type NextFunction } from "express";
import { ForbiddenError, UnauthorizedError } from "../core/errors.js";
import { verifyToken, type JwtPayload } from "../lib/jwt.js";
import {
  getSessionCookieName,
  getSessionCsrfCookieName,
  getSessionCsrfHeaderName,
} from "../modules/auth/session-cookie.js";

declare global {
  namespace Express {
    interface Request {
      user?: JwtPayload;
      authSource?: "bearer" | "cookie";
    }
  }
}

export function requireAuth(
  req: Request,
  _res: Response,
  next: NextFunction,
): void {
  const auth = resolveAuthToken(req);
  if (!auth) {
    next(new UnauthorizedError("Missing session token"));
    return;
  }

  try {
    req.user = verifyToken(auth.token);
    req.authSource = auth.source;
    if (auth.source === "cookie" && requiresCsrfCheck(req.method)) {
      validateCsrfToken(req);
    }
    next();
  } catch (err) {
    if (err instanceof ForbiddenError) {
      next(err);
      return;
    }
    next(new UnauthorizedError("Invalid or expired token"));
  }
}

export function optionalAuth(
  req: Request,
  _res: Response,
  next: NextFunction,
): void {
  const auth = resolveAuthToken(req);
  if (!auth) {
    next();
    return;
  }

  try {
    req.user = verifyToken(auth.token);
    req.authSource = auth.source;
  } catch {
    // ignore invalid token in optional auth
  }

  next();
}

function resolveAuthToken(req: Request): { token: string; source: "bearer" | "cookie" } | null {
  const authHeader = req.headers.authorization;
  if (authHeader?.startsWith("Bearer ")) {
    return { token: authHeader.slice(7), source: "bearer" };
  }

  const cookies = req.cookies as Record<string, string | undefined> | undefined;
  const cookieToken = cookies?.[getSessionCookieName()];
  return cookieToken?.trim() ? { token: cookieToken, source: "cookie" } : null;
}

function requiresCsrfCheck(method: string): boolean {
  return method === "POST" || method === "PUT" || method === "PATCH" || method === "DELETE";
}

function validateCsrfToken(req: Request): void {
  const cookies = req.cookies as Record<string, string | undefined> | undefined;
  const csrfCookie = cookies?.[getSessionCsrfCookieName()]?.trim();
  const csrfHeader =
    req.headers[getSessionCsrfHeaderName()] ?? req.headers["x-xsrf-token"];
  const csrfToken =
    typeof csrfHeader === "string"
      ? csrfHeader.trim()
      : Array.isArray(csrfHeader)
        ? csrfHeader[0]?.trim()
        : "";
  if (!csrfCookie || !csrfToken || csrfCookie !== csrfToken) {
    throw new ForbiddenError("CSRF token mismatch");
  }
}
