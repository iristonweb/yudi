import { db } from "@workspace/db";
import {
  itemsTable,
  tradeEventsTable,
  tradesTable,
  walletLedgerEntriesTable,
} from "@workspace/db/schema";
import { and, asc, desc, eq, gt, inArray, lt } from "drizzle-orm";
import { logger } from "../../lib/logger.js";
import { walletService } from "../wallet/wallet.service.js";
import { notificationService } from "../notifications/notification.service.js";

type TradeRow = typeof tradesTable.$inferSelect;

/** Deterministic, idempotent refund reference for expired trades. */
const expiryRefundReference = (tradeId: number) => `trade-expiry-refund-${tradeId}`;

/** How far back the sweeper looks for expired-but-unrefunded trades. */
const HEAL_LOOKBACK_MS = 24 * 60 * 60 * 1000;

const EXPIRABLE_STATUSES = ["pending", "offer_sent"] as const;

/**
 * Expires trades whose SLA window (`expiresAt`) has passed:
 * flips the trade to `expired`, releases the reserved item back to `available`
 * and refunds the buyer the full total price. Before this service existed,
 * `expiresAt` was written but never enforced, so abandoned trades locked items
 * forever and buyer funds stayed debited.
 */
export class TradeExpiryService {
  /**
   * Sweep all stale trades plus retry missing refunds for recently-expired
   * ones (self-heal after a transient refund failure).
   */
  async sweepExpiredTrades(
    limit = 100,
  ): Promise<{ expired: number; refunded: number }> {
    const stale = await db.query.tradesTable.findMany({
      where: and(
        inArray(tradesTable.status, [...EXPIRABLE_STATUSES]),
        lt(tradesTable.expiresAt, new Date()),
      ),
      orderBy: [asc(tradesTable.expiresAt)],
      limit: Math.min(Math.max(limit, 1), 500),
    });

    let expired = 0;
    let refunded = 0;
    for (const trade of stale) {
      const outcome = await this.expireOne(trade);
      if (outcome.expired) expired++;
      if (outcome.refunded) refunded++;
    }

    const healed = await this.healMissingRefunds(limit);
    return { expired, refunded: refunded + healed };
  }

  /**
   * Opportunistic per-user sweep — called from read paths (trade listing) so
   * refunds happen promptly even on plans where background workers/cron are
   * limited. Buyer-side only: the buyer is the party owed money.
   */
  async sweepStaleTradesForUser(userId: number, limit = 20): Promise<number> {
    const stale = await db.query.tradesTable.findMany({
      where: and(
        eq(tradesTable.buyerId, userId),
        inArray(tradesTable.status, [...EXPIRABLE_STATUSES]),
        lt(tradesTable.expiresAt, new Date()),
      ),
      orderBy: [asc(tradesTable.expiresAt)],
      limit: Math.min(Math.max(limit, 1), 100),
    });

    let expired = 0;
    for (const trade of stale) {
      const outcome = await this.expireOne(trade);
      if (outcome.expired) expired++;
    }
    return expired;
  }

  /** Expire one trade by id if it is stale; used by trade detail reads. */
  async expireTradeIfStale(tradeId: number): Promise<boolean> {
    const trade = await db.query.tradesTable.findFirst({
      where: eq(tradesTable.id, tradeId),
    });
    if (!trade) return false;
    if (!EXPIRABLE_STATUSES.includes(trade.status as (typeof EXPIRABLE_STATUSES)[number])) {
      return false;
    }
    if (!trade.expiresAt || trade.expiresAt >= new Date()) return false;
    return (await this.expireOne(trade)).expired;
  }

  private async expireOne(trade: TradeRow): Promise<{
    expired: boolean;
    refunded: boolean;
  }> {
    let expired = false;
    try {
      await db.transaction(async (tx) => {
        // Compare-and-set: only the caller that actually flips the status
        // proceeds to release the item; a concurrent completion/expiry loses.
        const rows = await tx
          .update(tradesTable)
          .set({ status: "expired", updatedAt: new Date() })
          .where(
            and(
              eq(tradesTable.id, trade.id),
              inArray(tradesTable.status, [...EXPIRABLE_STATUSES]),
            ),
          )
          .returning({ id: tradesTable.id });
        expired = rows.length > 0;
        if (!expired) return;

        await tx
          .update(itemsTable)
          .set({ status: "available", updatedAt: new Date() })
          .where(
            and(
              eq(itemsTable.id, trade.itemId),
              inArray(itemsTable.status, ["reserved", "in_trade"]),
            ),
          );

        await tx.insert(tradeEventsTable).values({
          tradeId: trade.id,
          eventType: "expired",
          eventStatus: "ok",
          actor: "system",
          payload: {
            reason: "sla_expired",
            refundedAmount: parseFloat(trade.totalPrice),
          },
        });
      });
    } catch (err) {
      logger.error({ err, tradeId: trade.id }, "Trade expiry transaction failed");
      return { expired: false, refunded: false };
    }

    if (!expired) return { expired: false, refunded: false };

    const refunded = await this.refundBuyer(trade);
    return { expired: true, refunded };
  }

  /**
   * Refund the buyer after expiry. Idempotent: the ledger referenceId is
   * unique, so a replayed refund rolls back instead of double-crediting.
   * Hold-based trades release the hold back to available; legacy trades
   * (pre-hold direct debits) get a plain credit — handled inside.
   */
  private async refundBuyer(trade: TradeRow): Promise<boolean> {
    try {
      await walletService.refundTradeFunds({
        userId: trade.buyerId,
        amount: parseFloat(trade.totalPrice),
        tradeId: trade.id,
        referenceId: expiryRefundReference(trade.id),
        metadata: "expired trade refund",
      });
      await notificationService.notify({
        userId: trade.buyerId,
        title: "Trade expired",
        message: `Trade #${trade.id} expired without completion. ${trade.totalPrice} USD was refunded to your balance.`,
      });
      return true;
    } catch (err) {
      logger.error(
        { err, tradeId: trade.id },
        "CRITICAL: expired trade refund failed — sweeper self-heal will retry within 24h",
      );
      return false;
    }
  }

  /**
   * Self-heal: find recently-expired trades whose refund entry is missing
   * (e.g. the credit write failed after the status flip) and retry it.
   */
  private async healMissingRefunds(limit: number): Promise<number> {
    const since = new Date(Date.now() - HEAL_LOOKBACK_MS);
    const recentlyExpired = await db.query.tradesTable.findMany({
      where: and(eq(tradesTable.status, "expired"), gt(tradesTable.updatedAt, since)),
      orderBy: [desc(tradesTable.updatedAt)],
      limit: Math.min(Math.max(limit, 1), 500),
    });

    let healed = 0;
    for (const trade of recentlyExpired) {
      const refundEntry = await db.query.walletLedgerEntriesTable.findFirst({
        where: eq(
          walletLedgerEntriesTable.referenceId,
          expiryRefundReference(trade.id),
        ),
      });
      if (refundEntry) continue;
      if (await this.refundBuyer(trade)) healed++;
    }
    return healed;
  }
}

export const tradeExpiryService = new TradeExpiryService();
