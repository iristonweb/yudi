import { db } from "@workspace/db";
import {
  itemsTable,
  tradeEventsTable,
  tradesTable,
  withdrawRequestsTable,
} from "@workspace/db/schema";
import { and, asc, eq, inArray, isNotNull } from "drizzle-orm";
import { logger } from "../../lib/logger.js";
import { AppError, NotFoundError } from "../../core/errors.js";
import { walletService } from "../wallet/wallet.service.js";
import { notificationService } from "../notifications/notification.service.js";
import { tradeExecutorService } from "../trading/trade-executor.service.js";
import {
  getSteamOfferClient,
  isSimulatedOfferId,
  type SteamOfferSnapshot,
} from "./steam-offer-client.js";

type TradeRow = typeof tradesTable.$inferSelect;
type WithdrawalRow = typeof withdrawRequestsTable.$inferSelect;

export type TradeReconcileAction =
  | "completed"
  | "failed"
  | "escrow_extended"
  | "waiting"
  | "unknown"
  | "skipped";

export type WithdrawalReconcileAction =
  | "completed"
  | "failed"
  | "waiting"
  | "unknown"
  | "skipped";

/**
 * Steam trade holds are up to 15 days; extend the platform SLA past that so
 * the expiry sweeper never refunds a trade whose offer is alive in escrow.
 */
const ESCROW_GRACE_MS = 16 * 24 * 60 * 60 * 1000;

/** Per-process reconcile throttle so background loops respect Steam rate limits. */
const RECONCILE_INTERVAL_MS = 60_000;

/**
 * Reconciles platform trades/withdrawals against the real Steam offer state
 * (IEconService/GetTradeOffer, read-only via the platform account's API key).
 *
 * State matrix (trades):
 * - accepted(3)            → settle via markTradeCompleted (CAS + fee split)
 * - in_escrow(10)          → extend expiresAt by the escrow grace window
 * - active(2)/needs_confirmation(9) → waiting, no action
 * - unknown(null)          → no action (offer not visible to this key's account)
 * - invalid/countered/expired/canceled/declined/invalid_items/canceled_by_second_factor
 *                          → trade failed + item released + buyer refunded
 *
 * Simulated offers (SIM- and WDR- prefixed ids from the executor) are always
 * skipped — until STEAM_API_KEY is configured and an admin attaches a real
 * offer id, the marketplace runs in simulated mode with unchanged behavior.
 */
export class OfferReconciliationService {
  private readonly tradeLastReconciledAt = new Map<number, number>();
  private readonly withdrawalLastReconciledAt = new Map<number, number>();

  async reconcileTradeOffer(tradeId: number): Promise<TradeReconcileAction> {
    const trade = await db.query.tradesTable.findFirst({
      where: eq(tradesTable.id, tradeId),
    });
    if (!trade) throw new NotFoundError("Trade", tradeId);
    return this.reconcileTradeRow(trade);
  }

  async reconcileDueTrades(
    limit = 25,
  ): Promise<{
    completed: number;
    failed: number;
    escrowExtended: number;
    waiting: number;
    unknown: number;
  }> {
    const counts = {
      completed: 0,
      failed: 0,
      escrowExtended: 0,
      waiting: 0,
      unknown: 0,
    };
    if (!getSteamOfferClient()) return counts; // simulated mode: nothing to verify

    const candidates = await db.query.tradesTable.findMany({
      where: and(
        inArray(tradesTable.status, ["pending", "offer_sent"]),
        isNotNull(tradesTable.steamTradeOfferId),
      ),
      orderBy: [asc(tradesTable.updatedAt)],
      limit: Math.min(Math.max(limit, 1), 100),
    });

    for (const trade of candidates) {
      const offerId = trade.steamTradeOfferId;
      if (!offerId || isSimulatedOfferId(offerId)) continue;
      if (this.recentlyChecked(this.tradeLastReconciledAt, trade.id)) continue;
      try {
        const action = await this.reconcileTradeRow(trade);
        if (action === "completed") counts.completed++;
        else if (action === "failed") counts.failed++;
        else if (action === "escrow_extended") counts.escrowExtended++;
        else if (action === "waiting") counts.waiting++;
        else if (action === "unknown") counts.unknown++;
      } catch (err) {
        logger.error({ err, tradeId: trade.id }, "Trade offer reconciliation failed");
      }
    }
    return counts;
  }

  async reconcileWithdrawalOffer(
    withdrawalId: number,
  ): Promise<WithdrawalReconcileAction> {
    const withdrawal = await db.query.withdrawRequestsTable.findFirst({
      where: eq(withdrawRequestsTable.id, withdrawalId),
    });
    if (!withdrawal) throw new NotFoundError("Withdrawal", withdrawalId);
    return this.reconcileWithdrawalRow(withdrawal);
  }

  async reconcileDueWithdrawals(
    limit = 25,
  ): Promise<{ completed: number; failed: number; waiting: number; unknown: number }> {
    const counts = { completed: 0, failed: 0, waiting: 0, unknown: 0 };
    if (!getSteamOfferClient()) return counts;

    const candidates = await db.query.withdrawRequestsTable.findMany({
      where: and(
        inArray(withdrawRequestsTable.status, ["processing", "sent"]),
        isNotNull(withdrawRequestsTable.steamTradeOfferId),
      ),
      orderBy: [asc(withdrawRequestsTable.updatedAt)],
      limit: Math.min(Math.max(limit, 1), 100),
    });

    for (const withdrawal of candidates) {
      const offerId = withdrawal.steamTradeOfferId;
      if (!offerId || isSimulatedOfferId(offerId)) continue;
      if (this.recentlyChecked(this.withdrawalLastReconciledAt, withdrawal.id)) continue;
      try {
        const action = await this.reconcileWithdrawalRow(withdrawal);
        if (action === "completed") counts.completed++;
        else if (action === "failed") counts.failed++;
        else if (action === "waiting") counts.waiting++;
        else if (action === "unknown") counts.unknown++;
      } catch (err) {
        logger.error(
          { err, withdrawalId: withdrawal.id },
          "Withdrawal offer reconciliation failed",
        );
      }
    }
    return counts;
  }

  private async reconcileTradeRow(trade: TradeRow): Promise<TradeReconcileAction> {
    if (trade.status !== "pending" && trade.status !== "offer_sent") {
      return "skipped";
    }
    const offerId = trade.steamTradeOfferId;
    if (!offerId || isSimulatedOfferId(offerId)) return "skipped";

    const client = getSteamOfferClient();
    if (!client) {
      throw new AppError(
        "STEAM_OFFERS_NOT_CONFIGURED",
        "STEAM_API_KEY is not configured — cannot verify Steam offers",
        503,
      );
    }

    const snapshot = await client.getTradeOffer(offerId);
    this.markChecked(this.tradeLastReconciledAt, trade.id);

    switch (snapshot.stateCode) {
      case 3: {
        await this.recordSteamEvent(trade.id, "steam_offer_accepted", snapshot);
        await tradeExecutorService.markTradeCompleted(trade.id);
        await this.notifyBestEffort(trade.buyerId, {
          title: "Trade completed",
          message: `Trade #${trade.id} completed — Steam confirmed the offer and the purchased item is yours.`,
        });
        return "completed";
      }
      case 10: {
        // Offer accepted but Steam holds the items (trade hold up to 15 days):
        // keep the trade alive past the hold so the expiry sweeper does not
        // refund a trade that is actually in flight.
        const extendedUntil = new Date(Date.now() + ESCROW_GRACE_MS);
        await db
          .update(tradesTable)
          .set({ expiresAt: extendedUntil, updatedAt: new Date() })
          .where(
            and(
              eq(tradesTable.id, trade.id),
              inArray(tradesTable.status, ["pending", "offer_sent"]),
            ),
          );
        await this.recordSteamEvent(trade.id, "steam_offer_in_escrow", snapshot);
        await this.notifyBestEffort(trade.buyerId, {
          title: "Trade in escrow",
          message: `Trade #${trade.id}: the offer was accepted and is held by Steam escrow (up to 15 days). No action needed.`,
        });
        return "escrow_extended";
      }
      case 2:
      case 9: {
        await this.recordSteamEvent(
          trade.id,
          "steam_offer_state_observed",
          snapshot,
        );
        return "waiting";
      }
      case null: {
        await this.recordSteamEvent(trade.id, "steam_offer_unknown", snapshot);
        logger.warn(
          { tradeId: trade.id, offerId },
          "Steam offer not visible to the configured API key account",
        );
        return "unknown";
      }
      default: {
        await this.failTradeFromSteam(trade, snapshot);
        return "failed";
      }
    }
  }

  /**
   * Terminal Steam state (canceled/declined/expired/countered/...): fail the
   * trade, release the item and refund the buyer. Compare-and-set + unique
   * ledger reference guarantee exactly one refund even against concurrent
   * sweeps/expiries.
   */
  private async failTradeFromSteam(trade: TradeRow, snapshot: SteamOfferSnapshot) {
    let winner = false;
    await db.transaction(async (tx) => {
      const rows = await tx
        .update(tradesTable)
        .set({ status: "failed", updatedAt: new Date() })
        .where(
          and(
            eq(tradesTable.id, trade.id),
            inArray(tradesTable.status, ["pending", "offer_sent"]),
          ),
        )
        .returning({ id: tradesTable.id });
      winner = rows.length > 0;
      if (!winner) return;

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
        eventType: "steam_offer_failed",
        eventStatus: "ok",
        actor: "reconciler",
        payload: {
          offerId: snapshot.offerId,
          stateCode: snapshot.stateCode,
          stateName: snapshot.stateName,
        },
      });
    });
    if (!winner) return;

    try {
      // Hold-based trades release the hold back to available; legacy trades
      // (pre-hold direct debits) get a plain credit — handled inside.
      await walletService.refundTradeFunds({
        userId: trade.buyerId,
        amount: parseFloat(trade.totalPrice),
        tradeId: trade.id,
        referenceId: `trade-steam-fail-refund-${trade.id}`,
        metadata: `Steam offer ${snapshot.stateName ?? "terminated"} — buyer refund`,
      });
    } catch (err) {
      logger.error(
        { err, tradeId: trade.id },
        "CRITICAL: Steam-fail refund failed — manual reconciliation required",
      );
    }

    await this.notifyBestEffort(trade.buyerId, {
      title: "Trade failed",
      message: `Trade #${trade.id}: the Steam offer was ${snapshot.stateName ?? "terminated"}. ${trade.totalPrice} USD was refunded to your balance.`,
    });
  }

  private async reconcileWithdrawalRow(
    withdrawal: WithdrawalRow,
  ): Promise<WithdrawalReconcileAction> {
    if (withdrawal.status !== "processing" && withdrawal.status !== "sent") {
      return "skipped";
    }
    const offerId = withdrawal.steamTradeOfferId;
    if (!offerId || isSimulatedOfferId(offerId)) return "skipped";

    const client = getSteamOfferClient();
    if (!client) {
      throw new AppError(
        "STEAM_OFFERS_NOT_CONFIGURED",
        "STEAM_API_KEY is not configured — cannot verify Steam offers",
        503,
      );
    }

    const snapshot = await client.getTradeOffer(offerId);
    this.markChecked(this.withdrawalLastReconciledAt, withdrawal.id);

    switch (snapshot.stateCode) {
      // Accepted — or accepted-and-held-by-escrow: either way the recipient
      // took the offer and the items are on their way out.
      case 3:
      case 10: {
        const rows = await db
          .update(withdrawRequestsTable)
          .set({ status: "completed", updatedAt: new Date() })
          .where(
            and(
              eq(withdrawRequestsTable.id, withdrawal.id),
              inArray(withdrawRequestsTable.status, ["processing", "sent"]),
            ),
          )
          .returning({ id: withdrawRequestsTable.id });
        if (rows.length > 0) {
          await this.notifyBestEffort(withdrawal.userId, {
            title: "Withdrawal completed",
            message: `Withdrawal #${withdrawal.id} completed — Steam confirmed the offer and the item was delivered.`,
          });
        }
        return "completed";
      }
      case 2:
      case 9:
        return "waiting";
      case null:
        logger.warn(
          { withdrawalId: withdrawal.id, offerId },
          "Steam withdrawal offer not visible to the configured API key account",
        );
        return "unknown";
      default: {
        await this.failWithdrawalFromSteam(withdrawal, snapshot);
        return "failed";
      }
    }
  }

  private async failWithdrawalFromSteam(
    withdrawal: WithdrawalRow,
    snapshot: SteamOfferSnapshot,
  ) {
    let winner = false;
    await db.transaction(async (tx) => {
      const rows = await tx
        .update(withdrawRequestsTable)
        .set({
          status: "failed",
          failureReason: `Steam offer ${snapshot.stateName ?? "terminated"} after send`,
          updatedAt: new Date(),
        })
        .where(
          and(
            eq(withdrawRequestsTable.id, withdrawal.id),
            inArray(withdrawRequestsTable.status, ["processing", "sent"]),
          ),
        )
        .returning({ id: withdrawRequestsTable.id });
      winner = rows.length > 0;
      if (!winner) return;

      await tx
        .update(itemsTable)
        .set({ status: "available", updatedAt: new Date() })
        .where(
          and(
            eq(itemsTable.id, withdrawal.itemId),
            inArray(itemsTable.status, ["in_trade", "withdrawn"]),
          ),
        );
    });
    if (!winner) return;

    await this.notifyBestEffort(withdrawal.userId, {
      title: "Withdrawal failed",
      message: `Withdrawal #${withdrawal.id}: the Steam offer was ${snapshot.stateName ?? "terminated"}. The item was returned to your inventory — you can retry the withdrawal.`,
    });
  }

  private async recordSteamEvent(
    tradeId: number,
    eventType: string,
    snapshot: SteamOfferSnapshot,
  ): Promise<void> {
    try {
      await db.insert(tradeEventsTable).values({
        tradeId,
        eventType,
        eventStatus: "ok",
        actor: "reconciler",
        payload: {
          offerId: snapshot.offerId,
          stateCode: snapshot.stateCode,
          stateName: snapshot.stateName,
        },
      });
    } catch (err) {
      logger.warn(
        { err, tradeId, eventType },
        "Failed to record Steam reconciliation event",
      );
    }
  }

  private async notifyBestEffort(
    userId: number,
    notification: { title: string; message: string },
  ): Promise<void> {
    try {
      await notificationService.notify({ userId, ...notification });
    } catch (err) {
      logger.warn({ err, userId }, "Reconciliation notification failed");
    }
  }

  private recentlyChecked(cache: Map<number, number>, id: number): boolean {
    const last = cache.get(id);
    return last !== undefined && Date.now() - last < RECONCILE_INTERVAL_MS;
  }

  private markChecked(cache: Map<number, number>, id: number): void {
    if (cache.size > 5_000) {
      const cutoff = Date.now() - RECONCILE_INTERVAL_MS;
      for (const [key, value] of cache) {
        if (value < cutoff) cache.delete(key);
      }
    }
    cache.set(id, Date.now());
  }
}

export const offerReconciliationService = new OfferReconciliationService();
