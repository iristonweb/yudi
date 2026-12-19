import {
  pgTable,
  text,
  serial,
  timestamp,
  numeric,
  integer,
  pgEnum,
  boolean,
  index,
} from "drizzle-orm/pg-core";
import { sql } from "drizzle-orm";
import { createInsertSchema, createSelectSchema } from "drizzle-zod";
import { z } from "zod/v4";
import { usersTable } from "./users.js";
import { itemsTable } from "./items.js";
import { tradesTable } from "./trades.js";

export const withdrawStatusEnum = pgEnum("withdraw_status", [
  "queued",
  "processing",
  "sent",
  "completed",
  "failed",
  "sla_breached",
  "compensated",
]);

export const withdrawRequestsTable = pgTable(
  "withdraw_requests",
  {
    id: serial("id").primaryKey(),
    userId: integer("user_id")
      .notNull()
      .references(() => usersTable.id),
    itemId: integer("item_id")
      .notNull()
      .references(() => itemsTable.id),
    tradeId: integer("trade_id").references(() => tradesTable.id),
    status: withdrawStatusEnum("status").notNull().default("queued"),
    tradeUrl: text("trade_url").notNull(),
    steamTradeOfferId: text("steam_trade_offer_id"),
    slaDeadlineAt: timestamp("sla_deadline_at").notNull(),
    slaBreached: boolean("sla_breach").notNull().default(false),
    compensationAmount: numeric("compensation_amount", {
      precision: 12,
      scale: 2,
    }),
    compensationPaidAt: timestamp("compensation_paid_at"),
    failureReason: text("failure_reason"),
    createdAt: timestamp("created_at").notNull().defaultNow(),
    updatedAt: timestamp("updated_at").notNull().defaultNow(),
  },
  (t) => ({
    userIdx: index("idx_withdraw_requests_user_id").on(t.userId),
    statusIdx: index("idx_withdraw_requests_status").on(t.status),
    // Partial index matching the SLA sweeper's WHERE clause.
    slaSweepIdx: index("idx_withdraw_requests_sla_sweep")
      .on(t.slaDeadlineAt)
      .where(sql`status = 'queued'`),
  }),
);

export const insertWithdrawRequestSchema = createInsertSchema(
  withdrawRequestsTable,
).omit({ id: true, createdAt: true, updatedAt: true });

export const selectWithdrawRequestSchema = createSelectSchema(
  withdrawRequestsTable,
);

export type InsertWithdrawRequest = z.infer<typeof insertWithdrawRequestSchema>;
export type WithdrawRequest = typeof withdrawRequestsTable.$inferSelect;
