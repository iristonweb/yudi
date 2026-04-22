import { Router } from "express";
import { tradeRouterService } from "../../modules/trading/trade-router.service.js";
import { db } from "@workspace/db";
import { tradesTable } from "@workspace/db/schema";
import { eq, or, desc, count } from "drizzle-orm";
import { requireAuth } from "../../middleware/auth.js";
import { strictRateLimit } from "../../middleware/rate-limit.js";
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

function parseCreateTradePayload(raw: unknown): {
  itemId: number;
  tradeType: "bot" | "p2p";
  idempotencyKey: string;
} {
  if (!raw || typeof raw !== "object") {
    throw new ValidationError("Request body must be an object");
  }
  const input = raw as Record<string, unknown>;
  const itemId = Number(input.itemId);
  if (!Number.isInteger(itemId) || itemId <= 0) {
    throw new ValidationError("itemId must be a positive integer");
  }
  const tradeType = input.tradeType;
  if (tradeType !== "bot" && tradeType !== "p2p") {
    throw new ValidationError("tradeType must be either 'bot' or 'p2p'");
  }
  const idempotencyKey =
    typeof input.idempotencyKey === "string" ? input.idempotencyKey.trim() : "";
  if (idempotencyKey.length < 8) {
    throw new ValidationError("idempotencyKey must be at least 8 characters");
  }
  return { itemId, tradeType, idempotencyKey };
}

router.get("/", requireAuth, async (req, res, next) => {
  try {
    const userId = req.user!.userId;
    const { limit, offset } = parsePagination(req.query.limit, req.query.offset);

    const userFilter = or(
      eq(tradesTable.buyerId, userId),
      eq(tradesTable.sellerId, userId),
    );

    const [trades, totalResult] = await Promise.all([
      db.query.tradesTable.findMany({
        where: userFilter,
        orderBy: [desc(tradesTable.createdAt)],
        limit,
        offset,
      }),
      db.select({ count: count() }).from(tradesTable).where(userFilter),
    ]);

    res.json({
      trades: trades.map(mapTrade),
      total: totalResult[0]?.count ?? 0,
    });
  } catch (err) {
    next(err);
  }
});

router.post("/", requireAuth, strictRateLimit, async (req, res, next) => {
  try {
    const { itemId, tradeType, idempotencyKey } = parseCreateTradePayload(req.body);

    const trade = await tradeRouterService.createTrade({
      buyerId: req.user!.userId,
      itemId,
      tradeType,
      idempotencyKey,
    });

    res.status(201).json(mapTrade(trade!));
  } catch (err) {
    next(err);
  }
});

router.get("/:tradeId", requireAuth, async (req, res, next) => {
  try {
    const tradeId = parseInt(String(req.params.tradeId), 10);
    if (!Number.isInteger(tradeId) || tradeId <= 0) {
      throw new ValidationError("tradeId must be a positive integer");
    }
    const userId = req.user!.userId;

    const trade = await db.query.tradesTable.findFirst({
      where: eq(tradesTable.id, tradeId),
    });

    if (!trade) {
      throw new NotFoundError("Trade", tradeId);
    }

    if (trade.buyerId !== userId && trade.sellerId !== userId) {
      throw new ForbiddenError("Access denied to this trade");
    }

    res.json(mapTrade(trade));
  } catch (err) {
    next(err);
  }
});

function mapTrade(trade: NonNullable<typeof tradesTable.$inferSelect>) {
  return {
    id: trade.id,
    buyerId: trade.buyerId,
    sellerId: trade.sellerId,
    itemId: trade.itemId,
    tradeType: trade.tradeType,
    status: trade.status,
    basePrice: parseFloat(trade.basePrice),
    liquidityFee: parseFloat(trade.liquidityFee),
    spread: parseFloat(trade.spread),
    totalPrice: parseFloat(trade.totalPrice),
    steamTradeOfferId: trade.steamTradeOfferId,
    expiresAt: trade.expiresAt?.toISOString() ?? null,
    completedAt: trade.completedAt?.toISOString() ?? null,
    createdAt: trade.createdAt.toISOString(),
  };
}

export default router;
