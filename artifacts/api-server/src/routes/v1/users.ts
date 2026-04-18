import { Router } from "express";
import { db } from "@workspace/db";
import { usersTable } from "@workspace/db/schema";
import { eq } from "drizzle-orm";
import { requireAuth } from "../../middleware/auth.js";
import { NotFoundError, ForbiddenError } from "../../core/errors.js";

const router = Router();

router.get("/:userId", async (req, res, next) => {
  try {
    const userId = parseInt(String(req.params.userId), 10);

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
      createdAt: user.createdAt,
      tradeUrl: user.tradeUrl,
      email: user.email,
    });
  } catch (err) {
    next(err);
  }
});

router.patch("/:userId", requireAuth, async (req, res, next) => {
  try {
    const userId = parseInt(String(req.params.userId), 10);

    if (req.user!.userId !== userId) {
      throw new ForbiddenError("You can only update your own profile");
    }

    const { tradeUrl, email } = req.body as {
      tradeUrl?: string;
      email?: string;
    };

    const [updated] = await db
      .update(usersTable)
      .set({
        ...(tradeUrl !== undefined ? { tradeUrl } : {}),
        ...(email !== undefined ? { email } : {}),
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
      createdAt: updated.createdAt,
      tradeUrl: updated.tradeUrl,
      email: updated.email,
    });
  } catch (err) {
    next(err);
  }
});

export default router;
