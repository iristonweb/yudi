import { Router } from "express";
import { db } from "@workspace/db";
import {
  executionJobsTable,
  itemsTable,
  kycReviewsTable,
  notificationsTable,
  payoutRequestsTable,
  riskFlagsTable,
  supportTicketsTable,
  tradeEventsTable,
  tradesTable,
  usersTable,
  withdrawRequestsTable,
} from "@workspace/db/schema";
import { and, desc, eq, inArray } from "drizzle-orm";
import { requireAuth } from "../../middleware/auth.js";
import { requireAdmin } from "../../middleware/admin.js";
import { strictRateLimit } from "../../middleware/rate-limit.js";
import { NotFoundError, ValidationError, ConflictError } from "../../core/errors.js";
import { tradeExecutorService } from "../../modules/trading/trade-executor.service.js";
import { tradeExpiryService } from "../../modules/trading/trade-expiry.service.js";
import { withdrawalSweepService } from "../../modules/withdrawals/withdrawal-sweep.service.js";
import { offerReconciliationService } from "../../modules/steam/offer-reconciliation.service.js";
import { isValidSteamOfferId } from "../../modules/steam/steam-offer-client.js";
import { riskEngineService } from "../../modules/risk/risk-engine.service.js";
import { steamCatalogSyncService } from "../../modules/catalog/steam-catalog-sync.service.js";
import { platformAccountService } from "../../modules/wallet/platform-account.service.js";

const router = Router();

router.use(strictRateLimit);
router.use(requireAuth, requireAdmin);

router.post("/executor/run", async (req, res, next) => {
  try {
    const limit = Math.min(
      Math.max(parseInt(String((req.body as Record<string, unknown>)?.limit ?? "20"), 10) || 20, 1),
      100,
    );
    const results = await tradeExecutorService.processDueJobs(limit);
    res.json({ processed: results.length, results });
  } catch (err) {
    next(err);
  }
});

/**
 * Manual sweep (also runs via cron at /api/cron/sweep): expires stale trades
 * (refund + release item), retries missing refunds, releases items stuck
 * behind overdue withdrawals and reconciles trades/withdrawals against real
 * Steam offer states (when STEAM_API_KEY is configured).
 */
router.post("/sweeper/run", async (req, res, next) => {
  try {
    const limit = Math.min(
      Math.max(parseInt(String((req.body as Record<string, unknown>)?.limit ?? "200"), 10) || 200, 1),
      500,
    );
    const trades = await tradeExpiryService.sweepExpiredTrades(limit);
    const sweptWithdrawals = await withdrawalSweepService.sweepOverdueWithdrawals(limit);
    const reconciledTrades = await offerReconciliationService.reconcileDueTrades(
      Math.min(Math.ceil(limit / 4), 100),
    );
    const reconciledWithdrawals =
      await offerReconciliationService.reconcileDueWithdrawals(
        Math.min(Math.ceil(limit / 4), 100),
      );
    res.json({
      expiredTrades: trades.expired,
      refundedTrades: trades.refunded,
      sweptWithdrawals,
      verifiedTrades: reconciledTrades.completed,
      steamFailedTrades: reconciledTrades.failed,
      verifiedWithdrawals: reconciledWithdrawals.completed,
      steamFailedWithdrawals: reconciledWithdrawals.failed,
    });
  } catch (err) {
    next(err);
  }
});

/** Attach a REAL Steam offer id to a trade (verified mode). */
router.post("/trades/:tradeId/attach-offer", async (req, res, next) => {
  try {
    const tradeId = parseInt(String(req.params.tradeId), 10);
    if (!Number.isInteger(tradeId) || tradeId <= 0) {
      throw new ValidationError("tradeId must be positive integer");
    }
    const offerId = String(
      (req.body as Record<string, unknown>)?.offerId ?? "",
    ).trim();
    if (!isValidSteamOfferId(offerId)) {
      throw new ValidationError("offerId must be a numeric Steam trade offer id (6-20 digits)");
    }

    const rows = await db
      .update(tradesTable)
      .set({ steamTradeOfferId: offerId, updatedAt: new Date() })
      .where(
        and(
          eq(tradesTable.id, tradeId),
          inArray(tradesTable.status, ["pending", "offer_sent"]),
        ),
      )
      .returning({ id: tradesTable.id });
    if (rows.length === 0) {
      throw new ConflictError(
        "Trade is not attachable (it must still be pending/offer_sent)",
      );
    }

    await db.insert(tradeEventsTable).values({
      tradeId,
      eventType: "steam_offer_attached",
      eventStatus: "ok",
      actor: "admin",
      payload: { offerId },
    });

    res.json({ success: true, offerId });
  } catch (err) {
    next(err);
  }
});

/** Reconcile a single trade against its real Steam offer state now. */
router.post("/trades/:tradeId/reconcile", async (req, res, next) => {
  try {
    const tradeId = parseInt(String(req.params.tradeId), 10);
    if (!Number.isInteger(tradeId) || tradeId <= 0) {
      throw new ValidationError("tradeId must be positive integer");
    }
    const action = await offerReconciliationService.reconcileTradeOffer(tradeId);
    res.json({ action });
  } catch (err) {
    next(err);
  }
});

/** Attach a REAL Steam offer id to a withdrawal (verified mode). */
router.post("/withdrawals/:withdrawalId/attach-offer", async (req, res, next) => {
  try {
    const withdrawalId = parseInt(String(req.params.withdrawalId), 10);
    if (!Number.isInteger(withdrawalId) || withdrawalId <= 0) {
      throw new ValidationError("withdrawalId must be positive integer");
    }
    const offerId = String(
      (req.body as Record<string, unknown>)?.offerId ?? "",
    ).trim();
    if (!isValidSteamOfferId(offerId)) {
      throw new ValidationError("offerId must be a numeric Steam trade offer id (6-20 digits)");
    }

    const rows = await db
      .update(withdrawRequestsTable)
      .set({ steamTradeOfferId: offerId, updatedAt: new Date() })
      .where(
        and(
          eq(withdrawRequestsTable.id, withdrawalId),
          inArray(withdrawRequestsTable.status, ["queued", "processing", "sent"]),
        ),
      )
      .returning({ id: withdrawRequestsTable.id });
    if (rows.length === 0) {
      throw new ConflictError(
        "Withdrawal is not attachable (it must still be queued/processing/sent)",
      );
    }

    res.json({ success: true, offerId });
  } catch (err) {
    next(err);
  }
});

/** Reconcile a single withdrawal against its real Steam offer state now. */
router.post("/withdrawals/:withdrawalId/reconcile", async (req, res, next) => {
  try {
    const withdrawalId = parseInt(String(req.params.withdrawalId), 10);
    if (!Number.isInteger(withdrawalId) || withdrawalId <= 0) {
      throw new ValidationError("withdrawalId must be positive integer");
    }
    const action = await offerReconciliationService.reconcileWithdrawalOffer(withdrawalId);
    res.json({ action });
  } catch (err) {
    next(err);
  }
});

router.post("/catalog/sync", async (req, res, next) => {
  try {
    const body = req.body as Record<string, unknown>;
    const count = Number(body.count ?? 100);
    const maxPages = Number(body.maxPages ?? 200);
    const query = typeof body.query === "string" ? body.query : "";
    if (!Number.isInteger(count) || count <= 0) {
      throw new ValidationError("count must be a positive integer");
    }
    if (!Number.isInteger(maxPages) || maxPages <= 0) {
      throw new ValidationError("maxPages must be a positive integer");
    }
    const result = await steamCatalogSyncService.syncCatalog({
      query,
      count,
      maxPages,
    });
    res.json({
      success: true,
      ...result,
    });
  } catch (err) {
    next(err);
  }
});

router.post("/trades/:tradeId/complete", async (req, res, next) => {
  try {
    const tradeId = parseInt(String(req.params.tradeId), 10);
    if (!Number.isInteger(tradeId) || tradeId <= 0) {
      throw new ValidationError("tradeId must be positive integer");
    }
    const completed = await tradeExecutorService.markTradeCompleted(tradeId);
    if (!completed) throw new NotFoundError("Trade", tradeId);
    res.json({ success: true });
  } catch (err) {
    next(err);
  }
});

router.get("/risk-flags", async (_req, res, next) => {
  try {
    const openFlags = await riskEngineService.listOpen(100);
    res.json({
      flags: openFlags.map((f) => ({
        id: f.id,
        userId: f.userId,
        tradeId: f.tradeId,
        reasonCode: f.reasonCode,
        severity: f.severity,
        status: f.status,
        signalValue: f.signalValue,
        createdAt: f.createdAt.toISOString(),
      })),
    });
  } catch (err) {
    next(err);
  }
});

router.post("/risk-flags/:flagId/resolve", async (req, res, next) => {
  try {
    const flagId = parseInt(String(req.params.flagId), 10);
    const note = String((req.body as Record<string, unknown>)?.note ?? "resolved");
    if (!Number.isInteger(flagId) || flagId <= 0) {
      throw new ValidationError("flagId must be positive integer");
    }
    const resolved = await riskEngineService.resolve(flagId, note);
    if (!resolved) throw new NotFoundError("RiskFlag", flagId);
    res.json({ success: true });
  } catch (err) {
    next(err);
  }
});

router.get("/queue", async (_req, res, next) => {
  try {
    const jobs = await db.query.executionJobsTable.findMany({
      orderBy: [desc(executionJobsTable.createdAt)],
      limit: 100,
    });
    res.json({
      jobs: jobs.map((j) => ({
        id: j.id,
        type: j.jobType,
        status: j.status,
        tradeId: j.tradeId,
        withdrawalId: j.withdrawalId,
        attempts: j.attempts,
        maxAttempts: j.maxAttempts,
        lastError: j.lastError,
        nextRunAt: j.nextRunAt.toISOString(),
      })),
    });
  } catch (err) {
    next(err);
  }
});

router.post("/payouts/:payoutId/decision", async (req, res, next) => {
  try {
    const payoutId = parseInt(String(req.params.payoutId), 10);
    const action = String((req.body as Record<string, unknown>)?.action ?? "");
    const note = String((req.body as Record<string, unknown>)?.note ?? "");
    if (!Number.isInteger(payoutId) || payoutId <= 0) {
      throw new ValidationError("payoutId must be positive integer");
    }
    if (action !== "approve" && action !== "reject") {
      throw new ValidationError("action must be approve or reject");
    }
    const [updated] = await db
      .update(payoutRequestsTable)
      .set({
        status: action === "approve" ? "processing" : "cancelled",
        riskNote: note || null,
        updatedAt: new Date(),
      })
      .where(eq(payoutRequestsTable.id, payoutId))
      .returning();
    if (!updated) throw new NotFoundError("PayoutRequest", payoutId);
    res.json({ success: true, status: updated.status });
  } catch (err) {
    next(err);
  }
});

router.post("/kyc/:reviewId/decision", async (req, res, next) => {
  try {
    const reviewId = parseInt(String(req.params.reviewId), 10);
    const action = String((req.body as Record<string, unknown>)?.action ?? "");
    const note = String((req.body as Record<string, unknown>)?.note ?? "");
    if (!Number.isInteger(reviewId) || reviewId <= 0) {
      throw new ValidationError("reviewId must be positive integer");
    }
    if (action !== "approve" && action !== "reject") {
      throw new ValidationError("action must be approve or reject");
    }
    const [review] = await db
      .update(kycReviewsTable)
      .set({
        status: action === "approve" ? "approved" : "rejected",
        reviewNote: note || null,
        reviewedBy: `admin:${req.user!.userId}`,
        updatedAt: new Date(),
      })
      .where(eq(kycReviewsTable.id, reviewId))
      .returning();
    if (!review) throw new NotFoundError("KycReview", reviewId);
    await db
      .update(usersTable)
      .set({ kycStatus: action === "approve" ? "verified" : "rejected", updatedAt: new Date() })
      .where(eq(usersTable.id, review.userId));
    res.json({ success: true, status: review.status });
  } catch (err) {
    next(err);
  }
});

router.post("/support/:ticketId/assign", async (req, res, next) => {
  try {
    const ticketId = parseInt(String(req.params.ticketId), 10);
    const assignee = String((req.body as Record<string, unknown>)?.assignee ?? "");
    if (!Number.isInteger(ticketId) || ticketId <= 0) {
      throw new ValidationError("ticketId must be positive integer");
    }
    if (!assignee.trim()) {
      throw new ValidationError("assignee is required");
    }
    const [ticket] = await db
      .update(supportTicketsTable)
      .set({
        assignedTo: assignee.trim(),
        status: "in_progress",
        updatedAt: new Date(),
      })
      .where(eq(supportTicketsTable.id, ticketId))
      .returning();
    if (!ticket) throw new NotFoundError("SupportTicket", ticketId);

    await db.insert(notificationsTable).values({
      userId: ticket.userId,
      channel: "in_app",
      title: "Support ticket updated",
      message: `Ticket #${ticket.id} is now assigned to ${assignee.trim()}.`,
    });

    res.json({ success: true });
  } catch (err) {
    next(err);
  }
});

/**
 * Iteration B part 2 — platform liquidity pool (BOT lane inventory).
 * Items owned by the SYSTEM account are the dedicated pool the BOT lane
 * fulfills from (the trade router rejects lane/ownership mismatches).
 * `add` moves an item into the pool; `retire` takes it off the market
 * (stays platform-owned, status `withdrawn`); re-adding is possible later.
 */
router.get("/bot-pool", async (_req, res, next) => {
  try {
    const platformUserId = await platformAccountService.getPlatformUserId();
    const rows = await db.query.itemsTable.findMany({
      where: eq(itemsTable.ownerId, platformUserId),
      orderBy: [desc(itemsTable.updatedAt)],
      limit: 500,
    });
    res.json({
      items: rows.map((item) => ({
        id: item.id,
        marketHashName: item.marketHashName,
        iconUrl: item.iconUrl,
        condition: item.condition,
        float: item.float ? parseFloat(item.float) : null,
        status: item.status,
        marketBasePrice: item.marketBasePrice
          ? parseFloat(item.marketBasePrice)
          : null,
        updatedAt: item.updatedAt.toISOString(),
      })),
      summary: {
        total: rows.length,
        available: rows.filter((item) => item.status === "available").length,
      },
    });
  } catch (err) {
    next(err);
  }
});

router.post("/bot-pool/:itemId/add", async (req, res, next) => {
  try {
    const itemId = parseInt(String(req.params.itemId), 10);
    if (!Number.isInteger(itemId) || itemId <= 0) {
      throw new ValidationError("itemId must be a positive integer");
    }
    const item = await db.query.itemsTable.findFirst({
      where: eq(itemsTable.id, itemId),
    });
    if (!item) throw new NotFoundError("Item", itemId);
    if (item.status === "reserved" || item.status === "in_trade" || item.status === "sold") {
      throw new ConflictError(
        `Item is ${item.status} and cannot be moved to the platform pool`,
      );
    }
    const platformUserId = await platformAccountService.getPlatformUserId();
    if (item.ownerId === platformUserId && item.status === "available") {
      throw new ConflictError("Item is already in the platform liquidity pool");
    }
    const [updated] = await db
      .update(itemsTable)
      .set({
        ownerId: platformUserId,
        status: "available",
        listedPrice: null,
        updatedAt: new Date(),
      })
      .where(eq(itemsTable.id, itemId))
      .returning();
    res.json({
      item: {
        id: updated!.id,
        ownerId: updated!.ownerId,
        status: updated!.status,
      },
    });
  } catch (err) {
    next(err);
  }
});

router.post("/bot-pool/:itemId/retire", async (req, res, next) => {
  try {
    const itemId = parseInt(String(req.params.itemId), 10);
    if (!Number.isInteger(itemId) || itemId <= 0) {
      throw new ValidationError("itemId must be a positive integer");
    }
    const platformUserId = await platformAccountService.getPlatformUserId();
    const [updated] = await db
      .update(itemsTable)
      .set({ status: "withdrawn", updatedAt: new Date() })
      .where(
        and(
          eq(itemsTable.id, itemId),
          eq(itemsTable.ownerId, platformUserId),
          eq(itemsTable.status, "available"),
        ),
      )
      .returning();
    if (!updated) throw new NotFoundError("Item", itemId);
    res.json({
      item: { id: updated.id, ownerId: updated.ownerId, status: updated.status },
    });
  } catch (err) {
    next(err);
  }
});

router.get("/dashboard", async (_req, res, next) => {
  try {
    const [openRisk, queuedPayouts, openTickets, queuedJobs, laneTrades, deadLetterJobs] =
      await Promise.all([
        db.query.riskFlagsTable.findMany({ where: eq(riskFlagsTable.status, "open"), limit: 1000 }),
        db.query.payoutRequestsTable.findMany({
          where: and(eq(payoutRequestsTable.status, "queued")),
          limit: 1000,
        }),
        db.query.supportTicketsTable.findMany({
          where: eq(supportTicketsTable.status, "open"),
          limit: 1000,
        }),
        db.query.executionJobsTable.findMany({
          where: eq(executionJobsTable.status, "queued"),
          limit: 1000,
        }),
        // Lane health (Iteration B): aggregate trades per lane. The windowed
        // fetch keeps the query relational/mockable; at current scale it
        // covers the whole table — revisit with SQL group-by when volume
        // grows (roadmap Iteration C).
        db.query.tradesTable.findMany({
          columns: { id: true, tradeType: true, status: true },
          limit: 5000,
        }),
        db.query.executionJobsTable.findMany({
          where: eq(executionJobsTable.status, "dead_letter"),
          columns: { tradeId: true },
          limit: 1000,
        }),
      ]);

    const tradeTypeById = new Map(laneTrades.map((t) => [t.id, t.tradeType]));
    const laneHealth = (["bot", "p2p"] as const).map((lane) => {
      const trades = laneTrades.filter((t) => t.tradeType === lane);
      const total = trades.length;
      const completed = trades.filter((t) => t.status === "completed").length;
      const expired = trades.filter((t) => t.status === "expired").length;
      const failed = trades.filter((t) => t.status === "failed").length;
      const deadLetter = deadLetterJobs.filter(
        (job) => job.tradeId != null && tradeTypeById.get(job.tradeId) === lane,
      ).length;
      return {
        lane,
        total,
        completed,
        expired,
        failed,
        deadLetter,
        fillRate: total > 0 ? Number((completed / total).toFixed(4)) : null,
        timeoutRate: total > 0 ? Number((expired / total).toFixed(4)) : null,
      };
    });

    res.json({
      openRiskFlags: openRisk.length,
      queuedPayouts: queuedPayouts.length,
      openSupportTickets: openTickets.length,
      queuedExecutionJobs: queuedJobs.length,
      laneHealth,
    });
  } catch (err) {
    next(err);
  }
});

export default router;
