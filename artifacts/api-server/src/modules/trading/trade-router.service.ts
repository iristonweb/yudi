import { db } from "@workspace/db";
import { tradesTable, itemsTable, tradeEventsTable } from "@workspace/db/schema";
import { and, eq } from "drizzle-orm";
import { pricingService } from "../pricing/transparent-calculator.service.js";
import { ConflictError, NotFoundError, AppError } from "../../core/errors.js";
import { logger } from "../../lib/logger.js";
import { tradeExecutorService } from "./trade-executor.service.js";
import { walletService } from "../wallet/wallet.service.js";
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
    const risk = await riskEngineService.evaluateTrade({
      userId: input.buyerId,
      tradeId: trade!.id,
      amount: totalPrice,
    });
    if (!risk.allowed) {
      await db
        .update(tradesTable)
        .set({
          status: "failed",
          updatedAt: new Date(),
        })
        .where(eq(tradesTable.id, trade!.id));
      throw new AppError(
        "RISK_REVIEW_REQUIRED",
        `Trade blocked by risk policy: ${risk.reasonCode}`,
        409,
      );
    }

    await walletService.debitAvailable({
      userId: input.buyerId,
      amount: totalPrice,
      kind: "trade_purchase",
      tradeId: trade!.id,
      referenceId: `trade-buy-${trade!.id}`,
      metadata: "trade creation debit",
    });

    await tradeExecutorService.enqueueTradeExecution(trade!.id);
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
}

export const tradeRouterService = new TradeRouterService();
