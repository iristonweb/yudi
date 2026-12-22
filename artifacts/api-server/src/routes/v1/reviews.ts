import { Router } from "express";
import { and, desc, eq, sql } from "drizzle-orm";
import { db } from "@workspace/db";
import { reviewsTable, usersTable } from "@workspace/db/schema";
import { AppError, ValidationError } from "../../core/errors.js";
import { requireAuth } from "../../middleware/auth.js";
import { defaultRateLimit, strictRateLimit } from "../../middleware/rate-limit.js";

const router = Router();

const isMissingTableError = (err: unknown): boolean =>
  typeof err === "object" &&
  err !== null &&
  (err as { code?: unknown }).code === "42P01";

const REVIEW_MIN_LENGTH = 3;
const REVIEW_MAX_LENGTH = 600;

/**
 * Public reviews feed for the landing page. Aggregates the average rating
 * over all approved reviews and returns the latest ones with the author's
 * public profile fields only (display name + avatar).
 * If the table has not been migrated yet (42P01), responds with an empty
 * payload and ready:false instead of a hard 500 — the UI hides the section.
 */
router.get("/", defaultRateLimit, async (req, res, next) => {
  try {
    const limit = Math.min(
      Math.max(parseInt(String(req.query.limit ?? "12"), 10) || 12, 1),
      50,
    );

    const [rows, aggregate] = await Promise.all([
      db
        .select({
          id: reviewsTable.id,
          rating: reviewsTable.rating,
          text: reviewsTable.text,
          createdAt: reviewsTable.createdAt,
          displayName: usersTable.displayName,
          avatarUrl: usersTable.avatarUrl,
        })
        .from(reviewsTable)
        .innerJoin(usersTable, eq(reviewsTable.userId, usersTable.id))
        .where(eq(reviewsTable.status, "approved"))
        .orderBy(desc(reviewsTable.updatedAt))
        .limit(limit),
      db
        .select({
          count: sql<number>`cast(count(*) as int)`,
          average: sql<string | null>`cast(avg(${reviewsTable.rating}) as double precision)`,
        })
        .from(reviewsTable)
        .where(eq(reviewsTable.status, "approved")),
    ]);

    res.json({
      ready: true,
      reviews: rows.map((row) => ({
        id: row.id,
        rating: row.rating,
        text: row.text,
        createdAt: row.createdAt.toISOString(),
        author: {
          displayName: row.displayName,
          avatarUrl: row.avatarUrl,
        },
      })),
      aggregate: {
        count: aggregate[0]?.count ?? 0,
        averageRating:
          aggregate[0]?.average != null
            ? Math.round(parseFloat(String(aggregate[0].average)) * 10) / 10
            : null,
      },
    });
  } catch (err) {
    if (isMissingTableError(err)) {
      res.json({
        ready: false,
        reviews: [],
        aggregate: { count: 0, averageRating: null },
      });
      return;
    }
    next(err);
  }
});

/**
 * Create or update the signed-in user's own review. One row per user
 * (unique index): a repeated POST is an edit, not a duplicate.
 */
router.post("/", requireAuth, strictRateLimit, async (req, res, next) => {
  try {
    const userId = req.user!.userId;
    const rating = Number(req.body?.rating);
    const text = typeof req.body?.text === "string" ? req.body.text.trim() : "";

    if (!Number.isInteger(rating) || rating < 1 || rating > 5) {
      throw new ValidationError("rating must be an integer between 1 and 5");
    }
    if (text.length < REVIEW_MIN_LENGTH || text.length > REVIEW_MAX_LENGTH) {
      throw new ValidationError(
        `text must be between ${REVIEW_MIN_LENGTH} and ${REVIEW_MAX_LENGTH} characters`,
      );
    }

    let created;
    try {
      const inserted = await db
        .insert(reviewsTable)
        .values({ userId, rating, text, status: "approved" })
        .onConflictDoUpdate({
          target: reviewsTable.userId,
          set: { rating, text, status: "approved", updatedAt: new Date() },
        })
        .returning();
      created = inserted[0];
    } catch (err) {
      if (isMissingTableError(err)) {
        throw new AppError(
          "REVIEWS_NOT_READY",
          "Reviews storage is not migrated yet — run `pnpm db:push`",
          503,
        );
      }
      throw err;
    }

    if (!created) {
      throw new AppError("REVIEW_CREATE_FAILED", "Review was not saved", 500);
    }

    res.status(201).json({
      review: {
        id: created.id,
        rating: created.rating,
        text: created.text,
        createdAt: created.createdAt.toISOString(),
      },
    });
  } catch (err) {
    next(err);
  }
});

/** List the signed-in user's own review (for prefilling the edit dialog). */
router.get("/me", requireAuth, defaultRateLimit, async (req, res, next) => {
  try {
    const userId = req.user!.userId;
    try {
      const rows = await db
        .select({
          rating: reviewsTable.rating,
          text: reviewsTable.text,
          updatedAt: reviewsTable.updatedAt,
        })
        .from(reviewsTable)
        .where(and(eq(reviewsTable.userId, userId), eq(reviewsTable.status, "approved")))
        .limit(1);
      const mine = rows[0];
      res.json({
        review: mine
          ? {
              rating: mine.rating,
              text: mine.text,
              updatedAt: mine.updatedAt.toISOString(),
            }
          : null,
      });
    } catch (err) {
      if (isMissingTableError(err)) {
        res.json({ review: null });
        return;
      }
      throw err;
    }
  } catch (err) {
    next(err);
  }
});

export default router;
