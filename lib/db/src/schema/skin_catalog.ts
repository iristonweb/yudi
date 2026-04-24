import {
  index,
  numeric,
  pgTable,
  serial,
  text,
  timestamp,
  uniqueIndex,
  boolean,
} from "drizzle-orm/pg-core";
import { createInsertSchema, createSelectSchema } from "drizzle-zod";
import { z } from "zod/v4";

export const skinCatalogTable = pgTable(
  "skin_catalog",
  {
    id: serial("id").primaryKey(),
    steamItemId: text("steam_item_id").notNull(),
    marketHashName: text("market_hash_name").notNull(),
    displayName: text("display_name").notNull(),
    weaponType: text("weapon_type"),
    weaponCategory: text("weapon_category"),
    rarity: text("rarity"),
    quality: text("quality"),
    isStatTrak: boolean("is_stat_trak").notNull().default(false),
    isSouvenir: boolean("is_souvenir").notNull().default(false),
    iconUrl: text("icon_url"),
    marketPrice: numeric("market_price", { precision: 12, scale: 2 }),
    firstSeenAt: timestamp("first_seen_at").notNull().defaultNow(),
    lastSeenAt: timestamp("last_seen_at").notNull().defaultNow(),
    createdAt: timestamp("created_at").notNull().defaultNow(),
    updatedAt: timestamp("updated_at").notNull().defaultNow(),
  },
  (t) => ({
    marketHashUnique: uniqueIndex("uq_skin_catalog_market_hash_name").on(
      t.marketHashName,
    ),
    steamItemIdIdx: index("idx_skin_catalog_steam_item_id").on(t.steamItemId),
    weaponCategoryIdx: index("idx_skin_catalog_weapon_category").on(
      t.weaponCategory,
    ),
    rarityIdx: index("idx_skin_catalog_rarity").on(t.rarity),
  }),
);

export const insertSkinCatalogSchema = createInsertSchema(skinCatalogTable).omit({
  id: true,
  createdAt: true,
  updatedAt: true,
});

export const selectSkinCatalogSchema = createSelectSchema(skinCatalogTable);

export type InsertSkinCatalog = z.infer<typeof insertSkinCatalogSchema>;
export type SkinCatalogEntry = typeof skinCatalogTable.$inferSelect;
