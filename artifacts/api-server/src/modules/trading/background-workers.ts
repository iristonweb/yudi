import { logger } from "../../lib/logger.js";
import { authChallengeCleanupService } from "../security/auth-challenge-cleanup.service.js";
import { tradeExecutorService } from "./trade-executor.service.js";
import { tradeExpiryService } from "./trade-expiry.service.js";
import { withdrawalSweepService } from "../withdrawals/withdrawal-sweep.service.js";
import { offerReconciliationService } from "../steam/offer-reconciliation.service.js";

let timer: NodeJS.Timeout | null = null;

export function startBackgroundWorkers(): void {
  const enabled = process.env["ENABLE_BACKGROUND_WORKERS"] === "true";
  if (!enabled || timer) return;

  const intervalMs = Number(process.env["BACKGROUND_WORKER_INTERVAL_MS"] ?? "5000");
  timer = setInterval(() => {
    void Promise.all([
      tradeExecutorService.processDueJobs(25),
      authChallengeCleanupService.expirePendingChallenges(200),
      tradeExpiryService.sweepExpiredTrades(50),
      withdrawalSweepService.sweepOverdueWithdrawals(50),
      offerReconciliationService.reconcileDueTrades(10),
      offerReconciliationService.reconcileDueWithdrawals(10),
    ])
      .then(
        (
          [
            results,
            expiredChallenges,
            trades,
            withdrawals,
            reconciledTrades,
            reconciledWithdrawals,
          ],
        ) => {
        if (results.length > 0) {
          logger.info({ processed: results.length, results }, "Background jobs processed");
        }
        if (expiredChallenges > 0) {
          logger.info(
            { expiredChallenges },
            "Expired auth challenges cleanup finished",
          );
        }
        if (trades.expired > 0 || trades.refunded > 0) {
          logger.info({ ...trades }, "Expired trades sweep finished");
        }
        if (withdrawals > 0) {
          logger.info(
            { sweptWithdrawals: withdrawals },
            "Overdue withdrawal sweep finished",
          );
        }
        if (
          reconciledTrades.completed > 0 ||
          reconciledTrades.failed > 0 ||
          reconciledWithdrawals.completed > 0 ||
          reconciledWithdrawals.failed > 0
        ) {
          logger.info(
            { reconciledTrades, reconciledWithdrawals },
            "Steam offer reconciliation finished",
          );
        }
      })
      .catch((err) => {
        logger.error({ err }, "Background job loop failed");
      });
  }, Math.max(intervalMs, 1000));

  logger.info({ intervalMs }, "Background workers started");
}
