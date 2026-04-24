import { Router } from "express";
import { db } from "@workspace/db";
import { usersTable } from "@workspace/db/schema";
import { eq } from "drizzle-orm";
import { requireAuth } from "../../middleware/auth.js";
import { defaultRateLimit, strictRateLimit } from "../../middleware/rate-limit.js";
import {
  NotFoundError,
  ForbiddenError,
  ValidationError,
} from "../../core/errors.js";

const router = Router();

function parseUserId(raw: string): number {
  const userId = parseInt(raw, 10);
  if (!Number.isInteger(userId) || userId <= 0) {
    throw new ValidationError("userId must be a positive integer");
  }
  return userId;
}

function parseProfilePatch(raw: unknown): { tradeUrl?: string; email?: string } {
  if (!raw || typeof raw !== "object") {
    throw new ValidationError("Request body must be an object");
  }

  const input = raw as Record<string, unknown>;
  const payload: { tradeUrl?: string; email?: string } = {};

  if ("tradeUrl" in input) {
    if (input.tradeUrl !== undefined && typeof input.tradeUrl !== "string") {
      throw new ValidationError("tradeUrl must be a string");
    }
    const normalized = typeof input.tradeUrl === "string" ? input.tradeUrl.trim() : "";
    payload.tradeUrl = normalized || undefined;
  }

  if ("email" in input) {
    if (input.email !== undefined && typeof input.email !== "string") {
      throw new ValidationError("email must be a string");
    }
    const normalized = typeof input.email === "string" ? input.email.trim() : "";
    if (normalized && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(normalized)) {
      throw new ValidationError("email must be a valid address");
    }
    payload.email = normalized || undefined;
  }

  if (!("tradeUrl" in payload) && !("email" in payload)) {
    throw new ValidationError("At least one profile field is required");
  }

  return payload;
}

router.get("/:userId", requireAuth, defaultRateLimit, async (req, res, next) => {
  try {
    const userId = parseUserId(String(req.params.userId));

    const user = await db.query.usersTable.findFirst({
      where: eq(usersTable.id, userId),
    });

    if (!user) {
      throw new NotFoundError("User", userId);
    }

    res.json({
      id: user.id,
      steamId: user.steamId,
      displayName: user.displayName,
      avatarUrl: user.avatarUrl,
      trustScore: user.trustScore,
      kycStatus: user.kycStatus,
      isActive: user.isActive,
      emailVerified: user.emailVerified,
      twoFactorEnabled: user.twoFactorEnabled,
      createdAt: user.createdAt,
      ...(req.user?.userId === userId
        ? {
            tradeUrl: user.tradeUrl,
            email: user.email,
          }
        : {}),
    });
  } catch (err) {
    next(err);
  }
});

router.patch("/:userId", requireAuth, strictRateLimit, async (req, res, next) => {
  try {
    const userId = parseUserId(String(req.params.userId));

    if (req.user!.userId !== userId) {
      throw new ForbiddenError("You can only update your own profile");
    }

    const { tradeUrl, email } = parseProfilePatch(req.body);

    const [updated] = await db
      .update(usersTable)
      .set({
        ...(tradeUrl !== undefined ? { tradeUrl } : {}),
        ...(email !== undefined ? { email, emailVerified: false } : {}),
        updatedAt: new Date(),
      })
      .where(eq(usersTable.id, userId))
      .returning();

    if (!updated) {
      throw new NotFoundError("User", userId);
    }

    res.json({
      id: updated.id,
      steamId: updated.steamId,
      displayName: updated.displayName,
      avatarUrl: updated.avatarUrl,
      trustScore: updated.trustScore,
      kycStatus: updated.kycStatus,
      isActive: updated.isActive,
      emailVerified: updated.emailVerified,
      twoFactorEnabled: updated.twoFactorEnabled,
      createdAt: updated.createdAt,
      tradeUrl: updated.tradeUrl,
      email: updated.email,
    });
  } catch (err) {
    next(err);
  }
});

export default router;
