import { db } from "@workspace/db";
import { tradesTable, itemsTable, tradeEventsTable } from "@workspace/db/schema";
import { and, eq, ne } from "drizzle-orm";
import { pricingService } from "../pricing/transparent-calculator.service.js";
import { ConflictError, NotFoundError, AppError } from "../../core/errors.js";
import { logger } from "../../lib/logger.js";
import { tradeExecutorService } from "./trade-executor.service.js";
import { walletService } from "../wallet/wallet.service.js";
import { platformAccountService } from "../wallet/platform-account.service.js";
import { riskEngineService } from "../risk/risk-engine.service.js";
import { notificationService } from "../notifications/notification.service.js";

export interface CreateTradeInput {
  buyerId: number;
  itemId: number;
  tradeType: "bot" | "p2p";
  idempotencyKey: string;
}

const SLA_MINUTES = {
  bot: 15,
  p2p: 60,
} as const;

export class TradeRouterService {
  async createTrade(input: CreateTradeInput) {
    const existing = await db.query.tradesTable.findFirst({
      where: eq(tradesTable.idempotencyKey, input.idempotencyKey),
    });

    if (existing) {
      if (existing.buyerId !== input.buyerId) {
        throw new ConflictError("Idempotency key already used by another user");
      }
      return existing;
    }

    const item = await db.query.itemsTable.findFirst({
      where: eq(itemsTable.id, input.itemId),
    });

    if (!item) {
      throw new NotFoundError("Item", input.itemId);
    }

    if (item.ownerId === input.buyerId) {
      throw new AppError("CANNOT_BUY_OWN_ITEM", "You cannot buy your own item", 409);
    }

    if (item.status !== "available") {
      throw new AppError(
        "ITEM_UNAVAILABLE",
        `Item is currently ${item.status}`,
        409,
      );
    }

    // Iteration B part 2 — dedicated lanes: BOT trades fulfill instantly from
    // the platform liquidity pool (items owned by the SYSTEM account), P2P
    // trades from user listings. The buyer cannot pick a lane the item is
    // not listed in.
    const platformUserId = await platformAccountService.getPlatformUserId();
    const isPoolItem = item.ownerId === platformUserId;
    if (input.tradeType === "bot" && !isPoolItem) {
      throw new AppError(
        "BOT_LANE_REQUIRES_POOL_ITEM",
        "BOT lane purchases are only available for items from the platform liquidity pool",
        409,
      );
    }
    if (input.tradeType === "p2p" && isPoolItem) {
      throw new AppError(
        "P2P_LANE_REQUIRES_USER_ITEM",
        "P2P lane purchases are only available for items listed by users",
        409,
      );
    }

    const basePrice = item.marketBasePrice
      ? parseFloat(item.marketBasePrice)
      : 1.0;

    const pricing = await pricingService.calculate({
      marketHashName: item.marketHashName,
      tradeType: input.tradeType,
      marketBasePrice: basePrice,
      itemId: item.id,
    });

    const expiresAt = new Date(
      Date.now() + SLA_MINUTES[input.tradeType] * 60_000,
    );

    const [trade] = await db.transaction(async (tx) => {
      const [reservedItem] = await tx
        .update(itemsTable)
        .set({ status: "reserved", updatedAt: new Date() })
        .where(
          and(eq(itemsTable.id, input.itemId), eq(itemsTable.status, "available")),
        )
        .returning();

      if (!reservedItem) {
        throw new AppError(
          "ITEM_UNAVAILABLE",
          "Item is no longer available for trading",
          409,
        );
      }

      const [created] = await tx
        .insert(tradesTable)
        .values({
          buyerId: input.buyerId,
          sellerId: item.ownerId,
          itemId: input.itemId,
          tradeType: input.tradeType,
          status: "pending",
          basePrice: pricing.marketBasePrice.toFixed(2),
          liquidityFee: pricing.liquidityFee.toFixed(2),
          spread: pricing.spread.toFixed(2),
          totalPrice: pricing.finalPrice.toFixed(2),
          idempotencyKey: input.idempotencyKey,
          expiresAt,
        })
        .returning();

      await tx.insert(tradeEventsTable).values({
        tradeId: created!.id,
        eventType: "created",
        eventStatus: "ok",
        actor: "system",
        payload: {
          tradeType: input.tradeType,
          buyerId: input.buyerId,
          itemId: input.itemId,
        },
      });
      return [created];
    });

    const totalPrice = parseFloat(trade!.totalPrice);
    let buyerFundsHeld = false;
    try {
      const risk = await riskEngineService.evaluateTrade({
        userId: input.buyerId,
        tradeId: trade!.id,
        amount: totalPrice,
      });
      if (!risk.allowed) {
        throw new AppError(
          "RISK_REVIEW_REQUIRED",
          `Trade blocked by risk policy: ${risk.reasonCode}`,
          409,
        );
      }

      // Iteration B hold semantics: buyer funds move into the hold bucket
      // (visible as holdBalance in the wallet) instead of silently leaving the
      // account at purchase; settlement consumes the hold, refunds release it.
      await walletService.placeTradeHold({
        userId: input.buyerId,
        amount: totalPrice,
        tradeId: trade!.id,
        metadata: "trade creation hold",
      });
      buyerFundsHeld = true;

      await tradeExecutorService.enqueueTradeExecution(trade!.id);
    } catch (err) {
      // Money-path integrity: any failure AFTER the trade/item reservation was
      // committed must release the reserved item and refund the buyer,
      // otherwise the item stays stuck in `reserved` forever.
      await this.compensateFailedTrade(trade!.id, { refundBuyer: buyerFundsHeld });
      throw err;
    }

    await notificationService.notify({
      userId: input.buyerId,
      title: "Trade created",
      message: `Trade #${trade!.id} was created. Item is reserved and execution started.`,
    });

    logger.info(
      {
        tradeId: trade?.id,
        tradeType: input.tradeType,
        itemId: input.itemId,
        buyerId: input.buyerId,
      },
      "Trade created",
    );

    return trade;
  }

  /**
   * Compensation for a committed trade whose post-commit steps (risk check,
   * buyer debit, execution enqueue) failed: mark the trade failed, release the
   * reserved item, refund the buyer when debited. Never throws — failures are
   * logged for manual reconciliation.
   */
  private async compensateFailedTrade(
    tradeId: number,
    input: { refundBuyer: boolean },
  ): Promise<void> {
    try {
      const trade = await db.query.tradesTable.findFirst({
        where: eq(tradesTable.id, tradeId),
      });
      if (!trade || trade.status === "completed") return;

      await db.transaction(async (tx) => {
        await tx
          .update(tradesTable)
          .set({ status: "failed", updatedAt: new Date() })
          .where(
            and(eq(tradesTable.id, tradeId), ne(tradesTable.status, "completed")),
          );

        await tx
          .update(itemsTable)
          .set({ status: "available", updatedAt: new Date() })
          .where(
            and(
              eq(itemsTable.id, trade.itemId),
              eq(itemsTable.status, "reserved"),
            ),
          );

        await tx.insert(tradeEventsTable).values({
          tradeId,
          eventType: "compensation",
          eventStatus: "ok",
          actor: "system",
          payload: { refundBuyer: input.refundBuyer },
        });
      });

      if (input.refundBuyer) {
        // Hold-based trades release the hold back to available; legacy trades
        // (pre-hold direct debits) get a plain credit — handled inside.
        await walletService.refundTradeFunds({
          userId: trade.buyerId,
          amount: parseFloat(trade.totalPrice),
          tradeId: trade.id,
          referenceId: `trade-refund-${trade.id}`,
          metadata: "compensation refund after failed trade creation",
        });
        await notificationService.notify({
          userId: trade.buyerId,
          title: "Trade refunded",
          message: `Trade #${trade.id} could not be processed; ${trade.totalPrice} USD was returned to your balance.`,
        });
      }

      logger.warn(
        { tradeId, refundBuyer: input.refundBuyer },
        "Trade compensated after post-commit failure",
      );
    } catch (err) {
      logger.error(
        { err, tradeId, refundBuyer: input.refundBuyer },
        "CRITICAL: trade compensation failed — manual reconciliation required",
      );
    }
  }
}

export const tradeRouterService = new TradeRouterService();
