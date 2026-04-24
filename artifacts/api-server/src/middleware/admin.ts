import type { NextFunction, Request, Response } from "express";
import { ForbiddenError } from "../core/errors.js";

function resolveAdminUserIds(): Set<number> {
  const raw = process.env["ADMIN_USER_IDS"] ?? "";
  return new Set(
    raw
      .split(",")
      .map((v) => parseInt(v.trim(), 10))
      .filter((v) => Number.isInteger(v) && v > 0),
  );
}

const adminIds = resolveAdminUserIds();

export function requireAdmin(req: Request, _res: Response, next: NextFunction): void {
  const userId = req.user?.userId;
  if (!userId || !adminIds.has(userId)) {
    next(new ForbiddenError("Admin access required"));
    return;
  }
  next();
}
