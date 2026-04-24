import {
  pgTable,
  serial,
  integer,
  numeric,
  text,
  timestamp,
  pgEnum,
  index,
} from "drizzle-orm/pg-core";
import { createInsertSchema, createSelectSchema } from "drizzle-zod";
import { z } from "zod/v4";
import { usersTable } from "./users.js";

export const payoutMethodEnum = pgEnum("payout_method", ["card", "crypto"]);
export const payoutStatusEnum = pgEnum("payout_status", [
  "queued",
  "risk_review",
  "processing",
  "paid",
  "failed",
  "cancelled",
]);

export const payoutRequestsTable = pgTable(
  "payout_requests",
  {
    id: serial("id").primaryKey(),
    userId: integer("user_id")
      .notNull()
      .references(() => usersTable.id),
    method: payoutMethodEnum("method").notNull(),
    status: payoutStatusEnum("status").notNull().default("queued"),
    amount: numeric("amount", { precision: 14, scale: 2 }).notNull(),
    destinationMasked: text("destination_masked").notNull(),
    providerRef: text("provider_ref"),
    riskNote: text("risk_note"),
    createdAt: timestamp("created_at").notNull().defaultNow(),
    updatedAt: timestamp("updated_at").notNull().defaultNow(),
  },
  (t) => ({
    userStatusIdx: index("idx_payout_requests_user_status").on(t.userId, t.status),
    createdIdx: index("idx_payout_requests_created_at").on(t.createdAt),
  }),
);

export const insertPayoutRequestSchema = createInsertSchema(payoutRequestsTable).omit({
  id: true,
  createdAt: true,
  updatedAt: true,
});

export const selectPayoutRequestSchema = createSelectSchema(payoutRequestsTable);

export type InsertPayoutRequest = z.infer<typeof insertPayoutRequestSchema>;
export type PayoutRequest = typeof payoutRequestsTable.$inferSelect;
