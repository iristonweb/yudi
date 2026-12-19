import {
  Router,
  type Request,
  type Response,
  type NextFunction,
} from "express";
import { timingSafeEqual } from "node:crypto";
import { tradeExecutorService } from "../modules/trading/trade-executor.service.js";
import { tradeExpiryService } from "../modules/trading/trade-expiry.service.js";
import { withdrawalSweepService } from "../modules/withdrawals/withdrawal-sweep.service.js";
import { offerReconciliationService } from "../modules/steam/offer-reconciliation.service.js";
import { logger } from "../lib/logger.js";

const router = Router();

/**
 * Vercel Cron sends `Authorization: Bearer $CRON_SECRET` when the env var is
 * configured on the project. Without a configured secret the endpoint stays
 * closed in production (nothing is exposed anonymously) and open in dev so it
 * can be exercised locally.
 */
function isAuthorizedCronRequest(req: Request): boolean {
  const expected = process.env.CRON_SECRET?.trim();
  if (!expected) {
    return process.env.NODE_ENV !== "production";
  }
  const header = req.headers.authorization ?? "";
  const token = header.startsWith("Bearer ") ? header.slice(7) : "";
  const provided = Buffer.from(token, "utf8");
  const secret = Buffer.from(expected, "utf8");
  return (
    provided.length === secret.length && timingSafeEqual(provided, secret)
  );
}

router.get("/sweep", async (req: Request, res: Response, next: NextFunction) => {
  try {
    if (!isAuthorizedCronRequest(req)) {
      res.status(401).json({ error: "Unauthorized", code: "CRON_UNAUTHORIZED" });
      return;
    }

    // Expire first so jobs are not executed for already-expired trades;
    // every step below is guarded and safe to re-run.
    const trades = await tradeExpiryService.sweepExpiredTrades(200);
    const reconciledTrades = await offerReconciliationService.reconcileDueTrades(25);
    const jobs = await tradeExecutorService.processDueJobs(50);
    const sweptWithdrawals = await withdrawalSweepService.sweepOverdueWithdrawals(200);
    const reconciledWithdrawals =
      await offerReconciliationService.reconcileDueWithdrawals(25);

    if (
      trades.expired > 0 ||
      trades.refunded > 0 ||
      sweptWithdrawals > 0 ||
      reconciledTrades.completed > 0 ||
      reconciledTrades.failed > 0 ||
      reconciledWithdrawals.completed > 0 ||
      reconciledWithdrawals.failed > 0
    ) {
      logger.info(
        {
          ...trades,
          processedJobs: jobs.length,
          sweptWithdrawals,
          reconciledTrades,
          reconciledWithdrawals,
        },
        "Cron sweep finished with actions taken",
      );
    }

    res.json({
      ok: true,
      expiredTrades: trades.expired,
      refundedTrades: trades.refunded,
      verifiedTrades: reconciledTrades.completed,
      steamFailedTrades: reconciledTrades.failed,
      processedJobs: jobs.length,
      sweptWithdrawals,
      verifiedWithdrawals: reconciledWithdrawals.completed,
      steamFailedWithdrawals: reconciledWithdrawals.failed,
    });
  } catch (err) {
    next(err);
  }
});

export default router;
