import { db } from "@workspace/db";
import {
  walletAccountsTable,
  walletLedgerEntriesTable,
  walletCurrencyEnum,
} from "@workspace/db/schema";
import { and, eq, sql } from "drizzle-orm";
import { AppError } from "../../core/errors.js";

type WalletCurrency = (typeof walletCurrencyEnum.enumValues)[number];

/**
 * Ledger reference that marks a trade as hold-based (Iteration B escrow
 * semantics). Its presence is the discriminator between new hold-placed
 * trades and legacy trades that debited the buyer directly at creation.
 */
const tradeHoldReference = (tradeId: number) => `trade-hold-${tradeId}`;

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

  /**
   * Place the buyer's trade funds on hold (Iteration B escrow semantics):
   * `available → hold` in ONE conditional UPDATE, so concurrent trades can
   * never double-spend the same funds. The ledger entry is the same
   * `trade_purchase` debit a purchase always wrote (the ledger mirrors
   * available-balance movements; the hold bucket is account state) — but the
   * dedicated `trade-hold-<tradeId>` reference marks the trade as hold-based:
   * settlement consumes the hold (settleTradeHold), refunds release it back
   * to available (refundTradeFunds).
   */
  async placeTradeHold(input: {
    userId: number;
    amount: number;
    tradeId: number;
    metadata?: string;
    currency?: WalletCurrency;
  }) {
    if (input.amount <= 0) {
      throw new AppError("INVALID_AMOUNT", "Amount must be > 0", 422);
    }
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
      // Atomic guard against races (double-spend / concurrent trades): the
      // pre-check above is only advisory; this conditional UPDATE re-verifies
      // funds at commit time while moving them into the hold bucket.
      const heldRows = await tx
        .update(walletAccountsTable)
        .set({
          availableBalance: sql`${walletAccountsTable.availableBalance} - ${amountRaw}::numeric`,
          holdBalance: sql`${walletAccountsTable.holdBalance} + ${amountRaw}::numeric`,
          updatedAt: new Date(),
          updatedReason: "trade_hold",
        })
        .where(
          and(
            eq(walletAccountsTable.id, account.id),
            sql`${walletAccountsTable.availableBalance} >= ${amountRaw}::numeric`,
          ),
        )
        .returning({ availableBalance: walletAccountsTable.availableBalance });

      if (!heldRows[0]) {
        throw new AppError("INSUFFICIENT_FUNDS", "Not enough available balance", 409, {
          available: currentAvailable,
          required: input.amount,
        });
      }

      // Ledger referenceId is UNIQUE — a replayed hold placement rolls the
      // whole transaction back (idempotent against queue retries).
      await tx.insert(walletLedgerEntriesTable).values({
        accountId: account.id,
        direction: "debit",
        kind: "trade_purchase",
        amount: amountRaw,
        referenceId: tradeHoldReference(input.tradeId),
        metadata: input.metadata ?? "trade hold placement",
        tradeId: input.tradeId,
      });
    });
  }

  /** Whether the trade's funds were placed on hold (vs. a legacy direct debit). */
  private async hasTradeHold(tradeId: number): Promise<boolean> {
    const entry = await db.query.walletLedgerEntriesTable.findFirst({
      where: eq(walletLedgerEntriesTable.referenceId, tradeHoldReference(tradeId)),
    });
    return entry != null;
  }

  /**
   * Consume the buyer's hold at settlement. Callers run this INSIDE the trade
   * completion CAS transaction (drizzle nests `db.transaction` as a savepoint):
   * either the status flip AND the hold consumption commit together, or a
   * crash can never leave a completed trade with funds stuck in hold.
   *
   * Legacy trades (created before holds, direct debit) have no hold ledger
   * entry — detected here and skipped: their funds already left the account
   * at creation. No ledger entry is written: the buyer's available balance
   * does not change here (the `trade_purchase` debit at hold placement already
   * recorded it) — only the hold bucket drains, while the seller/platform
   * credits record the money on their own accounts.
   */
  async settleTradeHold(input: {
    userId: number;
    amount: number;
    tradeId: number;
    currency?: WalletCurrency;
  }): Promise<boolean> {
    if (input.amount <= 0) {
      throw new AppError("INVALID_AMOUNT", "Amount must be > 0", 422);
    }
    if (!(await this.hasTradeHold(input.tradeId))) return false;

    const account = await this.ensureMainAccount(input.userId, input.currency ?? "USD");
    const amountRaw = input.amount.toFixed(2);
    await db.transaction(async (tx) => {
      const rows = await tx
        .update(walletAccountsTable)
        .set({
          holdBalance: sql`${walletAccountsTable.holdBalance} - ${amountRaw}::numeric`,
          updatedAt: new Date(),
          updatedReason: "trade_settlement",
        })
        .where(
          and(
            eq(walletAccountsTable.id, account.id),
            sql`${walletAccountsTable.holdBalance} >= ${amountRaw}::numeric`,
          ),
        )
        .returning({ holdBalance: walletAccountsTable.holdBalance });

      if (!rows[0]) {
        // The hold entry exists but the funds are gone — money integrity
        // violation; roll the whole settlement back and surface it loudly.
        throw new AppError(
          "HOLD_BALANCE_MISSING",
          `Hold balance is lower than ${amountRaw} for trade ${input.tradeId} — refusing settlement`,
          409,
        );
      }
    });
    return true;
  }

  /**
   * Refund buyer funds for a failed/expired/compensated trade. Hold-based
   * trades release the hold back to available (hold → available, atomic);
   * legacy trades get a plain credit, exactly as before holds existed. Both
   * paths write the SAME `hold_release` ledger credit with the caller's
   * referenceId, so idempotency (unique referenceId) and the sweeper
   * self-heal pass work unchanged.
   */
  async refundTradeFunds(input: {
    userId: number;
    amount: number;
    tradeId: number;
    referenceId: string;
    metadata?: string;
    currency?: WalletCurrency;
  }) {
    if (input.amount <= 0) {
      throw new AppError("INVALID_AMOUNT", "Amount must be > 0", 422);
    }

    if (!(await this.hasTradeHold(input.tradeId))) {
      // Legacy trade: the purchase was a direct debit — refund as a credit.
      await this.creditAvailable({
        userId: input.userId,
        amount: input.amount,
        kind: "hold_release",
        referenceId: input.referenceId,
        metadata: input.metadata,
        currency: input.currency,
        tradeId: input.tradeId,
      });
      return;
    }

    const account = await this.ensureMainAccount(input.userId, input.currency ?? "USD");
    const amountRaw = input.amount.toFixed(2);
    await db.transaction(async (tx) => {
      const rows = await tx
        .update(walletAccountsTable)
        .set({
          holdBalance: sql`${walletAccountsTable.holdBalance} - ${amountRaw}::numeric`,
          availableBalance: sql`${walletAccountsTable.availableBalance} + ${amountRaw}::numeric`,
          updatedAt: new Date(),
          updatedReason: "hold_release",
        })
        .where(
          and(
            eq(walletAccountsTable.id, account.id),
            sql`${walletAccountsTable.holdBalance} >= ${amountRaw}::numeric`,
          ),
        )
        .returning({ holdBalance: walletAccountsTable.holdBalance });

      if (!rows[0]) {
        // The hold entry exists but the funds are gone — refuse to mint a
        // credit out of nothing; the caller's retry/self-heal handles it.
        throw new AppError(
          "HOLD_BALANCE_MISSING",
          `Hold balance is lower than ${amountRaw} for trade ${input.tradeId} — refund blocked`,
          409,
        );
      }

      // Ledger referenceId is UNIQUE — a replayed refund rolls the hold
      // release back (idempotent on the money path).
      await tx.insert(walletLedgerEntriesTable).values({
        accountId: account.id,
        direction: "credit",
        kind: "hold_release",
        amount: amountRaw,
        referenceId: input.referenceId,
        metadata: input.metadata,
        tradeId: input.tradeId,
      });
    });
  }
}

export const walletService = new WalletService();
