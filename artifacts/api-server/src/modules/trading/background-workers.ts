import { logger } from "../../lib/logger.js";
import { authChallengeCleanupService } from "../security/auth-challenge-cleanup.service.js";
import { tradeExecutorService } from "./trade-executor.service.js";

let timer: NodeJS.Timeout | null = null;

export function startBackgroundWorkers(): void {
  const enabled = process.env["ENABLE_BACKGROUND_WORKERS"] === "true";
  if (!enabled || timer) return;

  const intervalMs = Number(process.env["BACKGROUND_WORKER_INTERVAL_MS"] ?? "5000");
  timer = setInterval(() => {
    void Promise.all([
      tradeExecutorService.processDueJobs(25),
      authChallengeCleanupService.expirePendingChallenges(200),
    ])
      .then(([results, expiredChallenges]) => {
        if (results.length > 0) {
          logger.info({ processed: results.length, results }, "Background jobs processed");
        }
        if (expiredChallenges > 0) {
          logger.info(
            { expiredChallenges },
            "Expired auth challenges cleanup finished",
          );
        }
      })
      .catch((err) => {
        logger.error({ err }, "Background job loop failed");
      });
  }, Math.max(intervalMs, 1000));

  logger.info({ intervalMs }, "Background workers started");
}
