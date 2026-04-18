import {
  pgTable,
  text,
  serial,
  timestamp,
  numeric,
  integer,
  jsonb,
  index,
} from "drizzle-orm/pg-core";
import { createInsertSchema, createSelectSchema } from "drizzle-zod";
import { z } from "zod/v4";
import { itemsTable } from "./items.js";

export const priceAuditLogsTable = pgTable(
  "price_audit_logs",
  {
    id: serial("id").primaryKey(),
    itemId: integer("item_id").references(() => itemsTable.id),
    marketHashName: text("market_hash_name").notNull(),
    marketBasePrice: numeric("market_base_price", {
      precision: 12,
      scale: 2,
    }).notNull(),
    liquidityFee: numeric("liquidity_fee", {
      precision: 12,
      scale: 2,
    }).notNull(),
    liquidityFeePercent: numeric("liquidity_fee_percent", {
      precision: 5,
      scale: 4,
    }).notNull(),
    spread: numeric("spread", { precision: 12, scale: 2 }).notNull(),
    spreadPercent: numeric("spread_percent", { precision: 5, scale: 4 }).notNull(),
    finalPrice: numeric("final_price", { precision: 12, scale: 2 }).notNull(),
    priceSource: text("price_source").notNull().default("steam_market"),
    tradeType: text("trade_type").notNull(),
    metadata: jsonb("metadata"),
    calculatedAt: timestamp("calculated_at").notNull().defaultNow(),
  },
  (t) => ({
    itemIdx: index("idx_price_audit_logs_item_id").on(t.itemId),
    calculatedAtIdx: index("idx_price_audit_logs_calculated_at").on(
      t.calculatedAt,
    ),
  }),
);

export const insertPriceAuditLogSchema = createInsertSchema(
  priceAuditLogsTable,
).omit({ id: true });

export const selectPriceAuditLogSchema =
  createSelectSchema(priceAuditLogsTable);

export type InsertPriceAuditLog = z.infer<typeof insertPriceAuditLogSchema>;
export type PriceAuditLog = typeof priceAuditLogsTable.$inferSelect;
