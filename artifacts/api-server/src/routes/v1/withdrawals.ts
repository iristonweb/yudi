import { Router } from "express";
import { withdrawalService } from "../../modules/withdrawals/withdrawal.service.js";
import { db } from "@workspace/db";
import { withdrawRequestsTable } from "@workspace/db/schema";
import { eq, desc, count } from "drizzle-orm";
import { requireAuth } from "../../middleware/auth.js";
import { strictRateLimit } from "../../middleware/rate-limit.js";
import { NotFoundError, ForbiddenError } from "../../core/errors.js";

const router = Router();

router.get("/", requireAuth, async (req, res, next) => {
  try {
    const userId = req.user!.userId;
    const limit = Math.min(parseInt(String(req.query.limit ?? "20"), 10), 100);
    const offset = parseInt(String(req.query.offset ?? "0"), 10);

    const userFilter = eq(withdrawRequestsTable.userId, userId);

    const [withdrawals, totalResult] = await Promise.all([
      db.query.withdrawRequestsTable.findMany({
        where: userFilter,
        orderBy: [desc(withdrawRequestsTable.createdAt)],
        limit,
        offset,
      }),
      db
        .select({ count: count() })
        .from(withdrawRequestsTable)
        .where(userFilter),
    ]);

    res.json({
      withdrawals: withdrawals.map(mapWithdrawal),
      total: totalResult[0]?.count ?? 0,
    });
  } catch (err) {
    next(err);
  }
});

router.post("/", requireAuth, strictRateLimit, async (req, res, next) => {
  try {
    const { itemId, tradeUrl } = req.body as {
      itemId: number;
      tradeUrl: string;
    };

    const withdrawal = await withdrawalService.createWithdrawal({
      userId: req.user!.userId,
      itemId,
      tradeUrl,
    });

    res.status(201).json(mapWithdrawal(withdrawal!));
  } catch (err) {
    next(err);
  }
});

router.get("/:withdrawalId", requireAuth, async (req, res, next) => {
  try {
    const withdrawalId = parseInt(String(req.params.withdrawalId), 10);
    const userId = req.user!.userId;

    const withdrawal = await db.query.withdrawRequestsTable.findFirst({
      where: eq(withdrawRequestsTable.id, withdrawalId),
    });

    if (!withdrawal) {
      throw new NotFoundError("Withdrawal", withdrawalId);
    }

    if (withdrawal.userId !== userId) {
      throw new ForbiddenError("Access denied to this withdrawal");
    }

    res.json(mapWithdrawal(withdrawal));
  } catch (err) {
    next(err);
  }
});

function mapWithdrawal(
  w: NonNullable<typeof withdrawRequestsTable.$inferSelect>,
) {
  return {
    id: w.id,
    userId: w.userId,
    itemId: w.itemId,
    tradeId: w.tradeId,
    status: w.status,
    tradeUrl: w.tradeUrl,
    steamTradeOfferId: w.steamTradeOfferId,
    slaDeadlineAt: w.slaDeadlineAt.toISOString(),
    slaBreached: w.slaBreached,
    compensationAmount: w.compensationAmount
      ? parseFloat(w.compensationAmount)
      : null,
    createdAt: w.createdAt.toISOString(),
  };
}

export default router;
