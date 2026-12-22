import type { NextFunction, Request, Response } from "express";
import { ForbiddenError } from "../core/errors.js";

/**
 * Project owner (vendor of YUDI ARENA). Steam IDs are stable across
 * re-logins, unlike the serial `users.id`, so the owner is pinned here and
 * extra admins can be added via ADMIN_STEAM_IDS / ADMIN_USER_IDS env vars
 * without touching the code.
 */
const OWNER_STEAM_ID = "76561199160535017";

/** Resolve lazily (not at module load) so tests and runtime env changes work. */
function resolveAdminUserIds(): Set<number> {
  const raw = process.env["ADMIN_USER_IDS"] ?? "";
  return new Set(
    raw
      .split(",")
      .map((v) => parseInt(v.trim(), 10))
      .filter((v) => Number.isInteger(v) && v > 0),
  );
}

function resolveAdminSteamIds(): Set<string> {
  const raw = process.env["ADMIN_STEAM_IDS"] ?? "";
  return new Set(
    raw
      .split(",")
      .map((v) => v.trim())
      .filter(Boolean),
  );
}

/** True when the user (by DB id or Steam id) must be granted admin rights. */
export function isAdminUser(
  userId: number | undefined | null,
  steamId: string | undefined | null,
): boolean {
  if (userId != null && resolveAdminUserIds().has(userId)) return true;
  if (steamId != null && (steamId === OWNER_STEAM_ID || resolveAdminSteamIds().has(steamId))) {
    return true;
  }
  return false;
}

export function requireAdmin(req: Request, _res: Response, next: NextFunction): void {
  const { userId, steamId } = req.user ?? {};
  if (!isAdminUser(userId, steamId)) {
    next(new ForbiddenError("Admin access required"));
    return;
  }
  next();
}
