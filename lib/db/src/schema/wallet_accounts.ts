import {
  pgTable,
  serial,
  integer,
  numeric,
  timestamp,
  text,
  pgEnum,
  uniqueIndex,
  index,
} from "drizzle-orm/pg-core";
import { createInsertSchema, createSelectSchema } from "drizzle-zod";
import { z } from "zod/v4";
import { usersTable } from "./users.js";

export const walletAccountTypeEnum = pgEnum("wallet_account_type", [
  "main",
  "hold",
  "bonus",
]);

export const walletCurrencyEnum = pgEnum("wallet_currency", ["USD", "USDT", "BTC"]);

export const walletAccountsTable = pgTable(
  "wallet_accounts",
  {
    id: serial("id").primaryKey(),
    userId: integer("user_id")
      .notNull()
      .references(() => usersTable.id),
    accountType: walletAccountTypeEnum("account_type").notNull().default("main"),
    currency: walletCurrencyEnum("currency").notNull().default("USD"),
    availableBalance: numeric("available_balance", { precision: 14, scale: 2 })
      .notNull()
      .default("0.00"),
    holdBalance: numeric("hold_balance", { precision: 14, scale: 2 })
      .notNull()
      .default("0.00"),
    updatedReason: text("updated_reason"),
    createdAt: timestamp("created_at").notNull().defaultNow(),
    updatedAt: timestamp("updated_at").notNull().defaultNow(),
  },
  (t) => ({
    uniquePerTypeCurrency: uniqueIndex("uq_wallet_accounts_user_type_currency").on(
      t.userId,
      t.accountType,
      t.currency,
    ),
    userIdx: index("idx_wallet_accounts_user_id").on(t.userId),
  }),
);

export const insertWalletAccountSchema = createInsertSchema(walletAccountsTable).omit({
  id: true,
  createdAt: true,
  updatedAt: true,
});

export const selectWalletAccountSchema = createSelectSchema(walletAccountsTable);

export type InsertWalletAccount = z.infer<typeof insertWalletAccountSchema>;
export type WalletAccount = typeof walletAccountsTable.$inferSelect;
