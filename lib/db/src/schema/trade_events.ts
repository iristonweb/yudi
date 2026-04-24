import {
  pgTable,
  serial,
  integer,
  text,
  timestamp,
  jsonb,
  index,
} from "drizzle-orm/pg-core";
import { createInsertSchema, createSelectSchema } from "drizzle-zod";
import { z } from "zod/v4";
import { tradesTable } from "./trades.js";

export const tradeEventsTable = pgTable(
  "trade_events",
  {
    id: serial("id").primaryKey(),
    tradeId: integer("trade_id")
      .notNull()
      .references(() => tradesTable.id),
    eventType: text("event_type").notNull(),
    eventStatus: text("event_status").notNull(),
    actor: text("actor").notNull().default("system"),
    payload: jsonb("payload"),
    createdAt: timestamp("created_at").notNull().defaultNow(),
  },
  (t) => ({
    tradeIdx: index("idx_trade_events_trade_id").on(t.tradeId),
    createdAtIdx: index("idx_trade_events_created_at").on(t.createdAt),
  }),
);

export const insertTradeEventSchema = createInsertSchema(tradeEventsTable).omit({
  id: true,
  createdAt: true,
});

export const selectTradeEventSchema = createSelectSchema(tradeEventsTable);

export type InsertTradeEvent = z.infer<typeof insertTradeEventSchema>;
export type TradeEvent = typeof tradeEventsTable.$inferSelect;
