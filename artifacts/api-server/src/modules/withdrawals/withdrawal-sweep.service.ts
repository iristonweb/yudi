import { db } from "@workspace/db";
import { itemsTable, withdrawRequestsTable } from "@workspace/db/schema";
import { and, asc, eq, lt } from "drizzle-orm";
import { logger } from "../../lib/logger.js";
import { notificationService } from "../notifications/notification.service.js";

type WithdrawalRow = typeof withdrawRequestsTable.$inferSelect;

/**
 * Sweeps withdrawal requests that exceeded their SLA window
 * (`slaDeadlineAt`) while still `queued`: marks them `sla_breached`,
 * returns the reserved item to the owner's inventory and notifies the user.
 * Before this service existed a stuck queue locked the item in `in_trade`
 * forever with no recovery path for the user.
 */
export class WithdrawalSweepService {
  async sweepOverdueWithdrawals(limit = 100): Promise<number> {
    const overdue = await db.query.withdrawRequestsTable.findMany({
      where: and(
        eq(withdrawRequestsTable.status, "queued"),
        lt(withdrawRequestsTable.slaDeadlineAt, new Date()),
      ),
      orderBy: [asc(withdrawRequestsTable.slaDeadlineAt)],
      limit: Math.min(Math.max(limit, 1), 500),
    });

    let swept = 0;
    for (const withdrawal of overdue) {
      const released = await this.sweepOne(withdrawal);
      if (released) swept++;
    }
    return swept;
  }

  private async sweepOne(withdrawal: WithdrawalRow): Promise<boolean> {
    let winner = false;
    try {
      await db.transaction(async (tx) => {
        // Compare-and-set: only the caller that actually flips the status
        // releases the item; a concurrent executor run loses gracefully.
        const rows = await tx
          .update(withdrawRequestsTable)
          .set({
            status: "sla_breached",
            slaBreached: true,
            failureReason: "SLA deadline exceeded before execution",
            updatedAt: new Date(),
          })
          .where(
            and(
              eq(withdrawRequestsTable.id, withdrawal.id),
              eq(withdrawRequestsTable.status, "queued"),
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
              eq(itemsTable.status, "in_trade"),
            ),
          );
      });
    } catch (err) {
      logger.error(
        { err, withdrawalId: withdrawal.id },
        "Withdrawal SLA sweep transaction failed",
      );
      return false;
    }

    if (!winner) return false;

    try {
      await notificationService.notify({
        userId: withdrawal.userId,
        title: "Withdrawal expired",
        message: `Withdrawal #${withdrawal.id} could not be processed within the SLA window. The item was returned to your inventory — you can retry the withdrawal.`,
      });
    } catch (err) {
      logger.error(
        { err, withdrawalId: withdrawal.id },
        "Withdrawal SLA notification failed (item was still released)",
      );
    }
    return true;
  }
}

export const withdrawalSweepService = new WithdrawalSweepService();
