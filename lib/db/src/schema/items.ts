import {
  pgTable,
  text,
  serial,
  timestamp,
  numeric,
  integer,
  boolean,
  pgEnum,
  index,
  uniqueIndex,
  jsonb,
} from "drizzle-orm/pg-core";
import { usersTable } from "./users.js";
import { createInsertSchema, createSelectSchema } from "drizzle-zod";
import { z } from "zod/v4";

export const itemConditionEnum = pgEnum("item_condition", [
  "factory_new",
  "minimal_wear",
  "field_tested",
  "well_worn",
  "battle_scarred",
]);

export const itemStatusEnum = pgEnum("item_status", [
  "available",
  "reserved",
  "in_trade",
  "sold",
  "withdrawn",
]);

export const itemsTable = pgTable(
  "items",
  {
    id: serial("id").primaryKey(),
    assetId: text("asset_id").notNull(),
    steamItemId: text("steam_item_id").notNull(),
    ownerId: integer("owner_id")
      .notNull()
      .references(() => usersTable.id),
    marketHashName: text("market_hash_name").notNull(),
    inspectUrl: text("inspect_url"),
    iconUrl: text("icon_url"),
    condition: itemConditionEnum("condition"),
    float: numeric("float", { precision: 10, scale: 8 }),
    rarity: text("rarity"),
    isStatTrak: boolean("is_stat_trak").notNull().default(false),
    isSouvenir: boolean("is_souvenir").notNull().default(false),
    status: itemStatusEnum("status").notNull().default("available"),
    listedPrice: numeric("listed_price", { precision: 12, scale: 2 }),
    marketBasePrice: numeric("market_base_price", { precision: 12, scale: 2 }),
    patternIndex: integer("pattern_index"),
    stickers: jsonb("stickers"),
    createdAt: timestamp("created_at").notNull().defaultNow(),
    updatedAt: timestamp("updated_at").notNull().defaultNow(),
  },
  (t) => ({
    ownerAssetUnique: uniqueIndex("uq_items_owner_asset").on(t.ownerId, t.assetId),
    statusIdx: index("idx_items_status").on(t.status),
    marketHashNameIdx: index("idx_items_market_hash_name").on(t.marketHashName),
    ownerIdx: index("idx_items_owner_id").on(t.ownerId),
  }),
);

export const insertItemSchema = createInsertSchema(itemsTable).omit({
  id: true,
  createdAt: true,
  updatedAt: true,
});

export const selectItemSchema = createSelectSchema(itemsTable);

export type InsertItem = z.infer<typeof insertItemSchema>;
export type Item = typeof itemsTable.$inferSelect;
