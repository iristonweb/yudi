import { db } from "@workspace/db";
import { withdrawRequestsTable, itemsTable } from "@workspace/db/schema";
import { and, eq } from "drizzle-orm";
import { NotFoundError, AppError } from "../../core/errors.js";
import { logger } from "../../lib/logger.js";
import { tradeExecutorService } from "../trading/trade-executor.service.js";

export interface CreateWithdrawalInput {
  userId: number;
  itemId: number;
  tradeUrl: string;
}

const SLA_WINDOW_MINUTES = 30;

export class WithdrawalService {
  async createWithdrawal(input: CreateWithdrawalInput) {
    const item = await db.query.itemsTable.findFirst({
      where: eq(itemsTable.id, input.itemId),
    });

    if (!item) {
      throw new NotFoundError("Item", input.itemId);
    }

    if (item.ownerId !== input.userId) {
      throw new AppError("FORBIDDEN", "You do not own this item", 403);
    }

    if (item.status !== "available") {
      throw new AppError(
        "ITEM_UNAVAILABLE",
        `Item is currently ${item.status}`,
        409,
      );
    }

    const slaDeadlineAt = new Date(Date.now() + SLA_WINDOW_MINUTES * 60_000);

    const [withdrawal] = await db.transaction(async (tx) => {
      const [reservedItem] = await tx
        .update(itemsTable)
        .set({ status: "in_trade", updatedAt: new Date() })
        .where(
          and(
            eq(itemsTable.id, input.itemId),
            eq(itemsTable.ownerId, input.userId),
            eq(itemsTable.status, "available"),
          ),
        )
        .returning();

      if (!reservedItem) {
        throw new AppError(
          "ITEM_UNAVAILABLE",
          "Item is no longer available for withdrawal",
          409,
        );
      }

      return tx
        .insert(withdrawRequestsTable)
        .values({
          userId: input.userId,
          itemId: input.itemId,
          status: "queued",
          tradeUrl: input.tradeUrl,
          slaDeadlineAt,
          slaBreached: false,
        })
        .returning();
    });

    logger.info(
      {
        withdrawalId: withdrawal?.id,
        userId: input.userId,
        itemId: input.itemId,
        slaDeadlineAt,
      },
      "Withdrawal queued",
    );

    await tradeExecutorService.enqueueWithdrawalExecution(withdrawal!.id);

    return withdrawal;
  }
}

export const withdrawalService = new WithdrawalService();
