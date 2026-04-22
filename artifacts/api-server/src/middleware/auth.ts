import { type Request, type Response, type NextFunction } from "express";
import { UnauthorizedError } from "../core/errors.js";
import { verifyToken, type JwtPayload } from "../lib/jwt.js";
import { getSessionCookieName } from "../modules/auth/session-cookie.js";

declare global {
  namespace Express {
    interface Request {
      user?: JwtPayload;
    }
  }
}

export function requireAuth(
  req: Request,
  _res: Response,
  next: NextFunction,
): void {
  const token = resolveAuthToken(req);
  if (!token) {
    next(new UnauthorizedError("Missing session token"));
    return;
  }

  try {
    req.user = verifyToken(token);
    next();
  } catch {
    next(new UnauthorizedError("Invalid or expired token"));
  }
}

export function optionalAuth(
  req: Request,
  _res: Response,
  next: NextFunction,
): void {
  const token = resolveAuthToken(req);
  if (!token) {
    next();
    return;
  }

  try {
    req.user = verifyToken(token);
  } catch {
    // ignore invalid token in optional auth
  }

  next();
}

function resolveAuthToken(req: Request): string | null {
  const authHeader = req.headers.authorization;
  if (authHeader?.startsWith("Bearer ")) {
    return authHeader.slice(7);
  }

  const cookies = req.cookies as Record<string, string | undefined> | undefined;
  const cookieToken = cookies?.[getSessionCookieName()];
  return cookieToken?.trim() ? cookieToken : null;
}
