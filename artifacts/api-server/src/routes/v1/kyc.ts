import { Router } from "express";
import { db } from "@workspace/db";
import { kycReviewsTable, usersTable } from "@workspace/db/schema";
import { desc, eq } from "drizzle-orm";
import { requireAuth } from "../../middleware/auth.js";
import { ValidationError } from "../../core/errors.js";
import { defaultRateLimit, strictRateLimit } from "../../middleware/rate-limit.js";

const router = Router();

router.get("/", requireAuth, defaultRateLimit, async (req, res, next) => {
  try {
    const reviews = await db.query.kycReviewsTable.findMany({
      where: eq(kycReviewsTable.userId, req.user!.userId),
      orderBy: [desc(kycReviewsTable.createdAt)],
      limit: 50,
    });
    res.json({
      reviews: reviews.map((r) => ({
        id: r.id,
        status: r.status,
        documentType: r.documentType,
        documentRef: r.documentRef,
        reviewNote: r.reviewNote,
        reviewedBy: r.reviewedBy,
        createdAt: r.createdAt.toISOString(),
        updatedAt: r.updatedAt.toISOString(),
      })),
    });
  } catch (err) {
    next(err);
  }
});

router.post("/submit", requireAuth, strictRateLimit, async (req, res, next) => {
  try {
    const body = req.body as Record<string, unknown>;
    const documentType =
      typeof body.documentType === "string" ? body.documentType.trim() : "";
    const documentRef =
      typeof body.documentRef === "string" ? body.documentRef.trim() : "";

    if (!documentType || !documentRef) {
      throw new ValidationError("documentType and documentRef are required");
    }

    const [review] = await db.transaction(async (tx) => {
      const [created] = await tx
        .insert(kycReviewsTable)
        .values({
          userId: req.user!.userId,
          status: "submitted",
          documentType,
          documentRef,
        })
        .returning();

      await tx
        .update(usersTable)
        .set({ kycStatus: "pending", updatedAt: new Date() })
        .where(eq(usersTable.id, req.user!.userId));
      return [created];
    });

    res.status(201).json({
      id: review!.id,
      status: review!.status,
      documentType: review!.documentType,
      createdAt: review!.createdAt.toISOString(),
    });
  } catch (err) {
    next(err);
  }
});

export default router;
