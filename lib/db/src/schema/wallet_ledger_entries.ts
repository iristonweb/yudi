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
import { walletAccountsTable } from "./wallet_accounts.js";
import { tradesTable } from "./trades.js";
import { withdrawRequestsTable } from "./withdraw_requests.js";

export const walletLedgerDirectionEnum = pgEnum("wallet_ledger_direction", [
  "credit",
  "debit",
]);

export const walletLedgerKindEnum = pgEnum("wallet_ledger_kind", [
  "deposit",
  "trade_purchase",
  "trade_sale_hold",
  "hold_release",
  "withdrawal",
  "fee",
  "manual_adjustment",
]);

export const walletLedgerEntriesTable = pgTable(
  "wallet_ledger_entries",
  {
    id: serial("id").primaryKey(),
    accountId: integer("account_id")
      .notNull()
      .references(() => walletAccountsTable.id),
    direction: walletLedgerDirectionEnum("direction").notNull(),
    kind: walletLedgerKindEnum("kind").notNull(),
    amount: numeric("amount", { precision: 14, scale: 2 }).notNull(),
    referenceId: text("reference_id").notNull().unique(),
    tradeId: integer("trade_id").references(() => tradesTable.id),
    withdrawalId: integer("withdrawal_id").references(() => withdrawRequestsTable.id),
    metadata: text("metadata"),
    createdAt: timestamp("created_at").notNull().defaultNow(),
  },
  (t) => ({
    accountIdx: index("idx_wallet_ledger_entries_account_id").on(t.accountId),
    tradeIdx: index("idx_wallet_ledger_entries_trade_id").on(t.tradeId),
    createdIdx: index("idx_wallet_ledger_entries_created_at").on(t.createdAt),
  }),
);

export const insertWalletLedgerEntrySchema = createInsertSchema(
  walletLedgerEntriesTable,
).omit({
  id: true,
  createdAt: true,
});

export const selectWalletLedgerEntrySchema =
  createSelectSchema(walletLedgerEntriesTable);

export type InsertWalletLedgerEntry = z.infer<typeof insertWalletLedgerEntrySchema>;
export type WalletLedgerEntry = typeof walletLedgerEntriesTable.$inferSelect;
