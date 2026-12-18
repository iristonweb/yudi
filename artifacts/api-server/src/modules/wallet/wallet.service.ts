import { db } from "@workspace/db";
import {
  walletAccountsTable,
  walletLedgerEntriesTable,
  walletCurrencyEnum,
} from "@workspace/db/schema";
import { and, eq, sql } from "drizzle-orm";
import { AppError } from "../../core/errors.js";

type WalletCurrency = (typeof walletCurrencyEnum.enumValues)[number];

export class WalletService {
  async ensureMainAccount(userId: number, currency: WalletCurrency = "USD") {
    const existing = await db.query.walletAccountsTable.findFirst({
      where: and(
        eq(walletAccountsTable.userId, userId),
        eq(walletAccountsTable.accountType, "main"),
        eq(walletAccountsTable.currency, currency),
      ),
    });
    if (existing) return existing;

    const [created] = await db
      .insert(walletAccountsTable)
      .values({
        userId,
        accountType: "main",
        currency,
        availableBalance: "0.00",
        holdBalance: "0.00",
        updatedReason: "account_bootstrap",
      })
      .returning();
    return created!;
  }

  async getSnapshot(userId: number, currency: WalletCurrency = "USD") {
    const account = await this.ensureMainAccount(userId, currency);
    return {
      accountId: account.id,
      currency: account.currency,
      availableBalance: parseFloat(account.availableBalance),
      holdBalance: parseFloat(account.holdBalance),
    };
  }

  async creditAvailable(input: {
    userId: number;
    amount: number;
    kind:
      | "deposit"
      | "hold_release"
      | "manual_adjustment"
      | "trade_sale_hold"
      | "fee";
    referenceId: string;
    metadata?: string;
    currency?: WalletCurrency;
    tradeId?: number;
    withdrawalId?: number;
  }) {
    if (input.amount <= 0) throw new AppError("INVALID_AMOUNT", "Amount must be > 0", 422);
    const account = await this.ensureMainAccount(input.userId, input.currency ?? "USD");
    const amountRaw = input.amount.toFixed(2);
    await db.transaction(async (tx) => {
      await tx
        .update(walletAccountsTable)
        .set({
          availableBalance: sql`${walletAccountsTable.availableBalance} + ${amountRaw}::numeric`,
          updatedAt: new Date(),
          updatedReason: input.kind,
        })
        .where(eq(walletAccountsTable.id, account.id));
      await tx.insert(walletLedgerEntriesTable).values({
        accountId: account.id,
        direction: "credit",
        kind: input.kind,
        amount: amountRaw,
        referenceId: input.referenceId,
        metadata: input.metadata,
        tradeId: input.tradeId,
        withdrawalId: input.withdrawalId,
      });
    });
  }

  async debitAvailable(input: {
    userId: number;
    amount: number;
    kind: "trade_purchase" | "withdrawal" | "fee" | "manual_adjustment";
    referenceId: string;
    metadata?: string;
    currency?: WalletCurrency;
    tradeId?: number;
    withdrawalId?: number;
  }) {
    if (input.amount <= 0) throw new AppError("INVALID_AMOUNT", "Amount must be > 0", 422);
    const account = await this.ensureMainAccount(input.userId, input.currency ?? "USD");
    const amountRaw = input.amount.toFixed(2);
    const currentAvailable = parseFloat(account.availableBalance);
    if (currentAvailable < input.amount) {
      throw new AppError("INSUFFICIENT_FUNDS", "Not enough available balance", 409, {
        available: currentAvailable,
        required: input.amount,
      });
    }

    await db.transaction(async (tx) => {
      // Atomic guard against races (double-spend / negative balance):
      // the balance check above is only a fast pre-check; this conditional
      // UPDATE re-verifies funds at commit time with row-level locking.
      const debitedRows = await tx
        .update(walletAccountsTable)
        .set({
          availableBalance: sql`${walletAccountsTable.availableBalance} - ${amountRaw}::numeric`,
          updatedAt: new Date(),
          updatedReason: input.kind,
        })
        .where(
          and(
            eq(walletAccountsTable.id, account.id),
            sql`${walletAccountsTable.availableBalance} >= ${amountRaw}::numeric`,
          ),
        )
        .returning({ availableBalance: walletAccountsTable.availableBalance });

      if (!debitedRows[0]) {
        throw new AppError("INSUFFICIENT_FUNDS", "Not enough available balance", 409, {
          available: currentAvailable,
          required: input.amount,
        });
      }

      // Ledger referenceId is UNIQUE — a replayed reference rolls the whole
      // transaction back, giving idempotency on the money path.
      await tx.insert(walletLedgerEntriesTable).values({
        accountId: account.id,
        direction: "debit",
        kind: input.kind,
        amount: amountRaw,
        referenceId: input.referenceId,
        metadata: input.metadata,
        tradeId: input.tradeId,
        withdrawalId: input.withdrawalId,
      });
    });
  }
}

export const walletService = new WalletService();
