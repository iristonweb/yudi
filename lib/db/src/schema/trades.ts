import {
  pgTable,
  text,
  serial,
  timestamp,
  numeric,
  integer,
  pgEnum,
  index,
} from "drizzle-orm/pg-core";
import { sql } from "drizzle-orm";
import { createInsertSchema, createSelectSchema } from "drizzle-zod";
import { z } from "zod/v4";
import { usersTable } from "./users.js";
import { itemsTable } from "./items.js";

export const tradeTypeEnum = pgEnum("trade_type", ["bot", "p2p"]);

export const tradeStatusEnum = pgEnum("trade_status", [
  "pending",
  "offer_sent",
  "accepted",
  "declined",
  "cancelled",
  "completed",
  "failed",
  "expired",
]);

export const tradesTable = pgTable(
  "trades",
  {
    id: serial("id").primaryKey(),
    buyerId: integer("buyer_id")
      .notNull()
      .references(() => usersTable.id),
    sellerId: integer("seller_id").references(() => usersTable.id),
    itemId: integer("item_id")
      .notNull()
      .references(() => itemsTable.id),
    tradeType: tradeTypeEnum("trade_type").notNull(),
    status: tradeStatusEnum("status").notNull().default("pending"),
    basePrice: numeric("base_price", { precision: 12, scale: 2 }).notNull(),
    liquidityFee: numeric("liquidity_fee", {
      precision: 12,
      scale: 2,
    }).notNull(),
    spread: numeric("spread", { precision: 12, scale: 2 }).notNull(),
    totalPrice: numeric("total_price", { precision: 12, scale: 2 }).notNull(),
    steamTradeOfferId: text("steam_trade_offer_id"),
    botSteamId: text("bot_steam_id"),
    idempotencyKey: text("idempotency_key").unique(),
    expiresAt: timestamp("expires_at"),
    completedAt: timestamp("completed_at"),
    createdAt: timestamp("created_at").notNull().defaultNow(),
    updatedAt: timestamp("updated_at").notNull().defaultNow(),
  },
  (t) => ({
    buyerIdx: index("idx_trades_buyer_id").on(t.buyerId),
    sellerIdx: index("idx_trades_seller_id").on(t.sellerId),
    itemIdx: index("idx_trades_item_id").on(t.itemId),
    createdAtIdx: index("idx_trades_created_at").on(t.createdAt),
    // Partial index matching the expiry sweeper's WHERE clause.
    expirySweepIdx: index("idx_trades_expiry_sweep")
      .on(t.expiresAt)
      .where(sql`status IN ('pending', 'offer_sent')`),
  }),
);

export const insertTradeSchema = createInsertSchema(tradesTable).omit({
  id: true,
  createdAt: true,
  updatedAt: true,
});

export const selectTradeSchema = createSelectSchema(tradesTable);

export type InsertTrade = z.infer<typeof insertTradeSchema>;
export type Trade = typeof tradesTable.$inferSelect;
