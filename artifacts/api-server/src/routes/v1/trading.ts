import { Router } from "express";
import { tradeRouterService } from "../../modules/trading/trade-router.service.js";
import { db } from "@workspace/db";
import { tradeEventsTable, tradesTable } from "@workspace/db/schema";
import { and, eq, or, desc, count } from "drizzle-orm";
import { requireAuth } from "../../middleware/auth.js";
import { defaultRateLimit, strictRateLimit } from "../../middleware/rate-limit.js";
import { NotFoundError, ForbiddenError, ValidationError, AppError } from "../../core/errors.js";
import { tradeExecutorService } from "../../modules/trading/trade-executor.service.js";
import { tradeExpiryService } from "../../modules/trading/trade-expiry.service.js";
import { isSimulatedOfferId } from "../../modules/steam/steam-offer-client.js";
import { captureRiskSignal } from "../../middleware/risk-signal.js";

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

router.get("/", requireAuth, defaultRateLimit, async (req, res, next) => {
  try {
    const userId = req.user!.userId;
    const { limit, offset } = parsePagination(req.query.limit, req.query.offset);
    const status = typeof req.query.status === "string" ? req.query.status.trim() : "";

    // Opportunistic expiry sweep for the requesting user: refunds the buyer
    // and releases items for trades past their SLA window. Cheap when clean
    // (one indexed query); never allowed to break the listing itself.
    try {
      await tradeExpiryService.sweepStaleTradesForUser(userId, 20);
    } catch {
      // best-effort — cron/admin sweeps remain the authoritative path
    }

    const userFilter = or(
      eq(tradesTable.buyerId, userId),
      eq(tradesTable.sellerId, userId),
    );

    const whereClause = status
      ? and(
          userFilter,
          eq(
            tradesTable.status,
            status as
              | "pending"
              | "offer_sent"
              | "accepted"
              | "declined"
              | "cancelled"
              | "completed"
              | "failed"
              | "expired",
          ),
        )
      : userFilter;

    const [trades, totalResult] = await Promise.all([
      db.query.tradesTable.findMany({
        where: whereClause,
        orderBy: [desc(tradesTable.createdAt)],
        limit,
        offset,
      }),
      db.select({ count: count() }).from(tradesTable).where(whereClause),
    ]);

    res.json({
      trades: trades.map(mapTrade),
      total: totalResult[0]?.count ?? 0,
    });
  } catch (err) {
    next(err);
  }
});

router.post(
  "/",
  requireAuth,
  captureRiskSignal,
  strictRateLimit,
  async (req, res, next) => {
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
},
);

router.get("/:tradeId", requireAuth, defaultRateLimit, async (req, res, next) => {
  try {
    const tradeId = parseInt(String(req.params.tradeId), 10);
    if (!Number.isInteger(tradeId) || tradeId <= 0) {
      throw new ValidationError("tradeId must be a positive integer");
    }
    const userId = req.user!.userId;

    // Expire this trade first when its SLA window passed, so the user sees the
    // refunded/released state instead of a stale pending row.
    try {
      await tradeExpiryService.expireTradeIfStale(tradeId);
    } catch {
      // best-effort — cron/admin sweeps remain the authoritative path
    }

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

router.get("/:tradeId/events", requireAuth, defaultRateLimit, async (req, res, next) => {
  try {
    const tradeId = parseInt(String(req.params.tradeId), 10);
    if (!Number.isInteger(tradeId) || tradeId <= 0) {
      throw new ValidationError("tradeId must be a positive integer");
    }
    const trade = await db.query.tradesTable.findFirst({
      where: eq(tradesTable.id, tradeId),
    });
    if (!trade) throw new NotFoundError("Trade", tradeId);
    if (trade.buyerId !== req.user!.userId && trade.sellerId !== req.user!.userId) {
      throw new ForbiddenError("Access denied to this trade");
    }
    const events = await db.query.tradeEventsTable.findMany({
      where: eq(tradeEventsTable.tradeId, tradeId),
      orderBy: [desc(tradeEventsTable.createdAt)],
      limit: 100,
    });
    res.json({
      events: events.map((e) => ({
        id: e.id,
        eventType: e.eventType,
        eventStatus: e.eventStatus,
        actor: e.actor,
        payload: e.payload,
        createdAt: e.createdAt.toISOString(),
      })),
    });
  } catch (err) {
    next(err);
  }
});

router.post("/:tradeId/confirm", requireAuth, strictRateLimit, async (req, res, next) => {
  try {
    const tradeId = parseInt(String(req.params.tradeId), 10);
    if (!Number.isInteger(tradeId) || tradeId <= 0) {
      throw new ValidationError("tradeId must be a positive integer");
    }
    const trade = await db.query.tradesTable.findFirst({
      where: eq(tradesTable.id, tradeId),
    });
    if (!trade) throw new NotFoundError("Trade", tradeId);
    if (trade.buyerId !== req.user!.userId && trade.sellerId !== req.user!.userId) {
      throw new ForbiddenError("Access denied to this trade");
    }

    // Trades backed by a REAL Steam offer settle only through verified
    // reconciliation (or explicit admin override) — a user self-confirm must
    // not bypass the upstream Steam state.
    if (trade.steamTradeOfferId && !isSimulatedOfferId(trade.steamTradeOfferId)) {
      throw new AppError(
        "TRADE_VERIFICATION_REQUIRED",
        "This trade is verified against a live Steam offer; it completes automatically once Steam confirms it",
        409,
      );
    }

    await tradeExecutorService.markTradeCompleted(tradeId);
    const updated = await db.query.tradesTable.findFirst({
      where: eq(tradesTable.id, tradeId),
    });
    res.json(mapTrade(updated!));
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
