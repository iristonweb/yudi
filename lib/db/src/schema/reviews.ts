import {
  pgTable,
  serial,
  integer,
  text,
  timestamp,
  index,
  uniqueIndex,
} from "drizzle-orm/pg-core";
import { createInsertSchema, createSelectSchema } from "drizzle-zod";
import { z } from "zod/v4";
import { usersTable } from "./users.js";

/**
 * Public player reviews shown on the marketplace landing page.
 * One review per user (upsert on userId): the latest edit wins.
 * Status starts as "approved" — a per-user unique constraint plus strict
 * rate limiting is the spam gate; a moderation flow can flip rows to
 * "hidden" later without a schema change.
 */
export const reviewsTable = pgTable(
  "reviews",
  {
    id: serial("id").primaryKey(),
    userId: integer("user_id")
      .notNull()
      .references(() => usersTable.id),
    rating: integer("rating").notNull(),
    text: text("text").notNull(),
    status: text("status").notNull().default("approved"),
    createdAt: timestamp("created_at").notNull().defaultNow(),
    updatedAt: timestamp("updated_at").notNull().defaultNow(),
  },
  (t) => ({
    userUnique: uniqueIndex("uq_reviews_user").on(t.userId),
    statusCreatedIdx: index("idx_reviews_status_created").on(
      t.status,
      t.createdAt,
    ),
  }),
);

export const insertReviewSchema = createInsertSchema(reviewsTable).omit({
  id: true,
  createdAt: true,
  updatedAt: true,
});

export const selectReviewSchema = createSelectSchema(reviewsTable);

export type InsertReview = z.infer<typeof insertReviewSchema>;
export type Review = typeof reviewsTable.$inferSelect;
