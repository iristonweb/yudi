import { db } from "@workspace/db";
import {
  executionJobsTable,
  itemsTable,
  tradeEventsTable,
  tradesTable,
  withdrawRequestsTable,
} from "@workspace/db/schema";
import { and, eq, inArray, lte, or } from "drizzle-orm";
import { logger } from "../../lib/logger.js";
import { AppError } from "../../core/errors.js";
import { walletService } from "../wallet/wallet.service.js";
import { platformAccountService } from "../wallet/platform-account.service.js";
import { notificationService } from "../notifications/notification.service.js";

const BASE_RETRY_DELAY_MS = 10_000;

export class TradeExecutorService {
  async enqueueTradeExecution(tradeId: number) {
    const dedupeKey = `trade:${tradeId}`;
    const existing = await db.query.executionJobsTable.findFirst({
      where: eq(executionJobsTable.dedupeKey, dedupeKey),
    });
    if (existing) return existing;

    const [job] = await db
      .insert(executionJobsTable)
      .values({
        jobType: "trade_execution",
        status: "queued",
        tradeId,
        dedupeKey,
        payload: {},
      })
      .returning();
    return job!;
  }

  async enqueueWithdrawalExecution(withdrawalId: number) {
    const dedupeKey = `withdrawal:${withdrawalId}`;
    const existing = await db.query.executionJobsTable.findFirst({
      where: eq(executionJobsTable.dedupeKey, dedupeKey),
    });
    if (existing) return existing;

    const [job] = await db
      .insert(executionJobsTable)
      .values({
        jobType: "withdrawal_execution",
        status: "queued",
        withdrawalId,
        dedupeKey,
        payload: {},
      })
      .returning();
    return job!;
  }

  async processDueJobs(limit = 20) {
    const due = await db.query.executionJobsTable.findMany({
      where: and(
        or(
          eq(executionJobsTable.status, "queued"),
          eq(executionJobsTable.status, "failed"),
        ),
        lte(executionJobsTable.nextRunAt, new Date()),
      ),
      limit: Math.min(Math.max(limit, 1), 100),
    });

    const results: Array<{ jobId: number; outcome: string }> = [];
    for (const job of due) {
      const outcome = await this.processOneJob(job.id);
      results.push({ jobId: job.id, outcome });
    }
    return results;
  }

  async processOneJob(jobId: number): Promise<string> {
    const job = await db.query.executionJobsTable.findFirst({
      where: eq(executionJobsTable.id, jobId),
    });
    if (!job) return "job_not_found";

    await db
      .update(executionJobsTable)
      .set({ status: "processing", updatedAt: new Date() })
      .where(eq(executionJobsTable.id, job.id));

    try {
      if (job.jobType === "trade_execution") {
        await this.executeTradeJob(job.tradeId!);
      } else {
        await this.executeWithdrawalJob(job.withdrawalId!);
      }

      await db
        .update(executionJobsTable)
        .set({ status: "succeeded", updatedAt: new Date(), lastError: null })
        .where(eq(executionJobsTable.id, job.id));

      return "succeeded";
    } catch (err) {
      const attempts = job.attempts + 1;
      const retryDelay = Math.min(BASE_RETRY_DELAY_MS * attempts, 120_000);
      const deadLetter = attempts >= job.maxAttempts;
      await db
        .update(executionJobsTable)
        .set({
          status: deadLetter ? "dead_letter" : "failed",
          attempts,
          lastError: err instanceof Error ? err.message : "unknown_error",
          nextRunAt: new Date(Date.now() + retryDelay),
          updatedAt: new Date(),
        })
        .where(eq(executionJobsTable.id, job.id));

      logger.error({ err, jobId: job.id }, "Execution job failed");
      return deadLetter ? "dead_letter" : "failed";
    }
  }

  private async executeTradeJob(tradeId: number) {
    const trade = await db.query.tradesTable.findFirst({
      where: eq(tradesTable.id, tradeId),
    });
    if (!trade) throw new Error("trade_not_found");
    if (trade.status !== "pending" && trade.status !== "offer_sent") {
      return;
    }

    const steamOfferId = `SIM-${trade.id}-${Date.now()}`;
    await db.transaction(async (tx) => {
      await tx
        .update(tradesTable)
        .set({
          status: "offer_sent",
          steamTradeOfferId: steamOfferId,
          updatedAt: new Date(),
        })
        .where(eq(tradesTable.id, trade.id));

      await tx.insert(tradeEventsTable).values({
        tradeId: trade.id,
        eventType: "offer_sent",
        eventStatus: "ok",
        actor: "executor",
        payload: { steamTradeOfferId: steamOfferId },
      });
    });
    await notificationService.notify({
      userId: trade.buyerId,
      title: "Steam offer sent",
      message: `Trade #${trade.id}: offer ${steamOfferId} has been sent for confirmation.`,
    });
  }

  private async executeWithdrawalJob(withdrawalId: number) {
    const withdrawal = await db.query.withdrawRequestsTable.findFirst({
      where: eq(withdrawRequestsTable.id, withdrawalId),
    });
    if (!withdrawal) throw new Error("withdrawal_not_found");
    if (withdrawal.status === "completed") return;

    const steamOfferId = `WDR-${withdrawal.id}-${Date.now()}`;
    await db.transaction(async (tx) => {
      await tx
        .update(withdrawRequestsTable)
        .set({
          status: "sent",
          steamTradeOfferId: steamOfferId,
          updatedAt: new Date(),
        })
        .where(eq(withdrawRequestsTable.id, withdrawal.id));

      await tx
        .update(itemsTable)
        .set({
          status: "withdrawn",
          updatedAt: new Date(),
        })
        .where(eq(itemsTable.id, withdrawal.itemId));
    });
    await notificationService.notify({
      userId: withdrawal.userId,
      title: "Withdrawal sent",
      message: `Withdrawal #${withdrawal.id}: offer ${steamOfferId} was sent.`,
    });
  }

  /**
   * Complete a trade: credit the seller the BASE price and capture the
   * marketplace fee (liquidity fee + spread) on the platform revenue account.
   *
   * Guards (money-critical):
   * - Only trades in `offer_sent`/`accepted` may be completed — this closes the
   *   "instant self-confirm from pending" money-printer hole.
   * - The status UPDATE is a compare-and-set (`WHERE status IN (...)` with
   *   `.returning()`): the loser of a concurrent confirm skips settlement
   *   entirely, so credits never run twice.
   * - Already-completed trades return the row unchanged (idempotent replay),
   *   and ledger UNIQUE referenceId is the second line of defense.
   */
  async markTradeCompleted(tradeId: number) {
    const trade = await db.query.tradesTable.findFirst({
      where: eq(tradesTable.id, tradeId),
    });
    if (!trade) return null;

    if (trade.status === "completed") {
      return trade;
    }

    if (trade.status !== "offer_sent" && trade.status !== "accepted") {
      throw new AppError(
        "TRADE_NOT_CONFIRMABLE",
        `Trade cannot be confirmed while it is in status "${trade.status}"`,
        409,
      );
    }

    let winner = false;
    await db.transaction(async (tx) => {
      const rows = await tx
        .update(tradesTable)
        .set({
          status: "completed",
          completedAt: new Date(),
          updatedAt: new Date(),
        })
        .where(
          and(
            eq(tradesTable.id, trade.id),
            inArray(tradesTable.status, ["offer_sent", "accepted"]),
          ),
        )
        .returning({ id: tradesTable.id });
      winner = rows.length > 0;
      if (!winner) return;

      // Iteration B hold semantics: consume the buyer's hold in the SAME
      // transaction (drizzle nests walletService's db.transaction as a
      // savepoint), so a completed trade can never leave funds stuck in hold.
      // Legacy trades (pre-hold direct debits) are a no-op inside.
      await walletService.settleTradeHold({
        userId: trade.buyerId,
        amount: parseFloat(trade.totalPrice),
        tradeId: trade.id,
      });

      await tx
        .update(itemsTable)
        .set({
          status: "sold",
          updatedAt: new Date(),
        })
        .where(eq(itemsTable.id, trade.itemId));

      await tx.insert(tradeEventsTable).values({
        tradeId: trade.id,
        eventType: "completed",
        eventStatus: "ok",
        actor: "executor",
        payload: {},
      });
    });

    if (!winner) {
      // A concurrent caller completed this trade first — settlement already ran.
      const current = await db.query.tradesTable.findFirst({
        where: eq(tradesTable.id, trade.id),
      });
      return current ?? trade;
    }

    const feeTotal = parseFloat(trade.liquidityFee) + parseFloat(trade.spread);

    // Seller settlement: base price only. The liquidity fee and the spread are
    // platform revenue and must never leak to the seller (previously the seller
    // received totalPrice and the platform earned nothing on any trade).
    if (trade.sellerId) {
      await walletService.creditAvailable({
        userId: trade.sellerId,
        amount: parseFloat(trade.basePrice),
        kind: "trade_sale_hold",
        referenceId: `trade-sale-${trade.id}`,
        tradeId: trade.id,
        metadata: "seller settlement (base price)",
      });
      await notificationService.notify({
        userId: trade.sellerId,
        title: "Trade completed",
        message: `Trade #${trade.id} completed. ${trade.basePrice} USD was credited to your balance (marketplace fee: ${feeTotal.toFixed(2)} USD).`,
      });
    } else {
      // Platform-owned item (BOT lane): the platform acts as the seller.
      const platformUserId = await platformAccountService.getPlatformUserId();
      await walletService.creditAvailable({
        userId: platformUserId,
        amount: parseFloat(trade.basePrice),
        kind: "trade_sale_hold",
        referenceId: `trade-sale-${trade.id}`,
        tradeId: trade.id,
        metadata: "platform-owned item settlement",
      });
    }

    // Platform fee revenue (liquidity fee + spread) on every completed trade.
    if (feeTotal > 0) {
      const platformUserId = await platformAccountService.getPlatformUserId();
      await walletService.creditAvailable({
        userId: platformUserId,
        amount: feeTotal,
        kind: "fee",
        referenceId: `platform-fee-${trade.id}`,
        tradeId: trade.id,
        metadata: "marketplace fee (liquidity fee + spread)",
      });
    }

    const completed = await db.query.tradesTable.findFirst({
      where: eq(tradesTable.id, trade.id),
    });
    return completed ?? trade;
  }
}

export const tradeExecutorService = new TradeExecutorService();
