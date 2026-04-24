import { Router } from "express";
import { db } from "@workspace/db";
import {
  executionJobsTable,
  payoutRequestsTable,
  riskFlagsTable,
  supportTicketsTable,
  tradesTable,
  withdrawRequestsTable,
} from "@workspace/db/schema";
import { eq } from "drizzle-orm";
import { requireAuth } from "../../middleware/auth.js";
import { requireAdmin } from "../../middleware/admin.js";
import { strictRateLimit } from "../../middleware/rate-limit.js";
import {
  getMetricsSnapshot,
  renderPrometheusMetrics,
} from "../../modules/observability/metrics.js";

const router = Router();

router.get("/metrics", strictRateLimit, requireAuth, requireAdmin, async (_req, res, next) => {
  try {
    const [
      pendingTrades,
      completedTrades,
      queuedWithdrawals,
      deadLetterJobs,
      openRiskFlags,
      queuedPayouts,
      openTickets,
    ] = await Promise.all([
      db.query.tradesTable.findMany({ where: eq(tradesTable.status, "pending"), limit: 5000 }),
      db.query.tradesTable.findMany({ where: eq(tradesTable.status, "completed"), limit: 5000 }),
      db.query.withdrawRequestsTable.findMany({
        where: eq(withdrawRequestsTable.status, "queued"),
        limit: 5000,
      }),
      db.query.executionJobsTable.findMany({
        where: eq(executionJobsTable.status, "dead_letter"),
        limit: 5000,
      }),
      db.query.riskFlagsTable.findMany({ where: eq(riskFlagsTable.status, "open"), limit: 5000 }),
      db.query.payoutRequestsTable.findMany({
        where: eq(payoutRequestsTable.status, "queued"),
        limit: 5000,
      }),
      db.query.supportTicketsTable.findMany({
        where: eq(supportTicketsTable.status, "open"),
        limit: 5000,
      }),
    ]);

    res.json({
      timestamp: new Date().toISOString(),
      trades: {
        pending: pendingTrades.length,
        completed: completedTrades.length,
      },
      withdrawals: {
        queued: queuedWithdrawals.length,
      },
      execution: {
        deadLetter: deadLetterJobs.length,
      },
      risk: {
        openFlags: openRiskFlags.length,
      },
      payouts: {
        queued: queuedPayouts.length,
      },
      support: {
        openTickets: openTickets.length,
      },
      http: getMetricsSnapshot(),
    });
  } catch (err) {
    next(err);
  }
});

router.get(
  "/metrics/prometheus",
  strictRateLimit,
  requireAuth,
  requireAdmin,
  (_req, res) => {
    res.type("text/plain; version=0.0.4");
    res.send(renderPrometheusMetrics());
  },
);

export default router;
