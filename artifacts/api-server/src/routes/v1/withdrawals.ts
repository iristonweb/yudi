import { Router } from "express";
import { withdrawalService } from "../../modules/withdrawals/withdrawal.service.js";
import { db } from "@workspace/db";
import { withdrawRequestsTable } from "@workspace/db/schema";
import { and, eq, desc, count } from "drizzle-orm";
import { requireAuth } from "../../middleware/auth.js";
import { defaultRateLimit, strictRateLimit } from "../../middleware/rate-limit.js";
import { NotFoundError, ForbiddenError, ValidationError } from "../../core/errors.js";

const router = Router();

function parsePagination(rawLimit: unknown, rawOffset: unknown): {
  limit: number;
  offset: number;
} {
  const limit = parseInt(String(rawLimit ?? "20"), 10);
  const offset = parseInt(String(rawOffset ?? "0"), 10);
  if (!Number.isInteger(limit) || !Number.isInteger(offset) || limit <= 0 || offset < 0) {
    throw new ValidationError("limit/offset must be valid integers");
  }
  return { limit: Math.min(limit, 100), offset };
}

function parseCreateWithdrawalPayload(raw: unknown): {
  itemId: number;
  tradeUrl: string;
} {
  if (!raw || typeof raw !== "object") {
    throw new ValidationError("Request body must be an object");
  }
  const input = raw as Record<string, unknown>;
  const itemId = Number(input.itemId);
  if (!Number.isInteger(itemId) || itemId <= 0) {
    throw new ValidationError("itemId must be a positive integer");
  }
  const tradeUrl = typeof input.tradeUrl === "string" ? input.tradeUrl.trim() : "";
  if (!tradeUrl) {
    throw new ValidationError("tradeUrl is required");
  }
  try {
    const parsed = new URL(tradeUrl);
    if (!/steamcommunity\.com$/i.test(parsed.hostname)) {
      throw new ValidationError("tradeUrl must point to steamcommunity.com");
    }
  } catch (err) {
    if (err instanceof ValidationError) throw err;
    throw new ValidationError("tradeUrl must be a valid URL");
  }
  return { itemId, tradeUrl };
}

router.get("/", requireAuth, defaultRateLimit, async (req, res, next) => {
  try {
    const userId = req.user!.userId;
    const { limit, offset } = parsePagination(req.query.limit, req.query.offset);
    const status = typeof req.query.status === "string" ? req.query.status.trim() : "";

    const userFilter = eq(withdrawRequestsTable.userId, userId);
    const whereClause = status
      ? and(
          userFilter,
          eq(
            withdrawRequestsTable.status,
            status as
              | "queued"
              | "processing"
              | "sent"
              | "completed"
              | "failed"
              | "sla_breached"
              | "compensated",
          ),
        )
      : userFilter;

    const [withdrawals, totalResult] = await Promise.all([
      db.query.withdrawRequestsTable.findMany({
        where: whereClause,
        orderBy: [desc(withdrawRequestsTable.createdAt)],
        limit,
        offset,
      }),
      db
        .select({ count: count() })
        .from(withdrawRequestsTable)
        .where(whereClause),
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
    const { itemId, tradeUrl } = parseCreateWithdrawalPayload(req.body);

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

router.get("/:withdrawalId", requireAuth, defaultRateLimit, async (req, res, next) => {
  try {
    const withdrawalId = parseInt(String(req.params.withdrawalId), 10);
    if (!Number.isInteger(withdrawalId) || withdrawalId <= 0) {
      throw new ValidationError("withdrawalId must be a positive integer");
    }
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
