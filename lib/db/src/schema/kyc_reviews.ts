import {
  pgTable,
  serial,
  integer,
  text,
  timestamp,
  pgEnum,
  index,
} from "drizzle-orm/pg-core";
import { createInsertSchema, createSelectSchema } from "drizzle-zod";
import { z } from "zod/v4";
import { usersTable } from "./users.js";

export const kycReviewStatusEnum = pgEnum("kyc_review_status", [
  "submitted",
  "pending",
  "approved",
  "rejected",
]);

export const kycReviewsTable = pgTable(
  "kyc_reviews",
  {
    id: serial("id").primaryKey(),
    userId: integer("user_id")
      .notNull()
      .references(() => usersTable.id),
    status: kycReviewStatusEnum("status").notNull().default("submitted"),
    documentType: text("document_type").notNull(),
    documentRef: text("document_ref").notNull(),
    reviewNote: text("review_note"),
    reviewedBy: text("reviewed_by"),
    createdAt: timestamp("created_at").notNull().defaultNow(),
    updatedAt: timestamp("updated_at").notNull().defaultNow(),
  },
  (t) => ({
    userIdx: index("idx_kyc_reviews_user_id").on(t.userId),
    statusIdx: index("idx_kyc_reviews_status").on(t.status),
  }),
);

export const insertKycReviewSchema = createInsertSchema(kycReviewsTable).omit({
  id: true,
  createdAt: true,
  updatedAt: true,
});

export const selectKycReviewSchema = createSelectSchema(kycReviewsTable);

export type InsertKycReview = z.infer<typeof insertKycReviewSchema>;
export type KycReview = typeof kycReviewsTable.$inferSelect;
