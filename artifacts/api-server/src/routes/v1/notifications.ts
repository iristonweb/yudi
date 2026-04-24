import { Router } from "express";
import { db } from "@workspace/db";
import { notificationsTable } from "@workspace/db/schema";
import { and, desc, eq } from "drizzle-orm";
import { requireAuth } from "../../middleware/auth.js";
import { NotFoundError, ValidationError } from "../../core/errors.js";
import { defaultRateLimit, strictRateLimit } from "../../middleware/rate-limit.js";

const router = Router();

router.get("/", requireAuth, defaultRateLimit, async (req, res, next) => {
  try {
    const limit = Math.min(
      Math.max(parseInt(String(req.query.limit ?? "30"), 10) || 30, 1),
      100,
    );
    const rows = await db.query.notificationsTable.findMany({
      where: eq(notificationsTable.userId, req.user!.userId),
      orderBy: [desc(notificationsTable.createdAt)],
      limit,
    });

    res.json({
      notifications: rows.map((n) => ({
        id: n.id,
        channel: n.channel,
        title: n.title,
        message: n.message,
        isRead: n.isRead,
        createdAt: n.createdAt.toISOString(),
        readAt: n.readAt?.toISOString() ?? null,
      })),
    });
  } catch (err) {
    next(err);
  }
});

router.post("/:notificationId/read", requireAuth, strictRateLimit, async (req, res, next) => {
  try {
    const notificationId = parseInt(String(req.params.notificationId), 10);
    if (!Number.isInteger(notificationId) || notificationId <= 0) {
      throw new ValidationError("notificationId must be positive integer");
    }

    const [updated] = await db
      .update(notificationsTable)
      .set({ isRead: true, readAt: new Date() })
      .where(
        and(
          eq(notificationsTable.id, notificationId),
          eq(notificationsTable.userId, req.user!.userId),
        ),
      )
      .returning();

    if (!updated) {
      throw new NotFoundError("Notification", notificationId);
    }

    res.json({ success: true });
  } catch (err) {
    next(err);
  }
});

export default router;
