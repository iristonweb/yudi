import { logger } from "../../lib/logger.js";
import { tradeExecutorService } from "./trade-executor.service.js";

let timer: NodeJS.Timeout | null = null;

export function startBackgroundWorkers(): void {
  const enabled = process.env["ENABLE_BACKGROUND_WORKERS"] === "true";
  if (!enabled || timer) return;

  const intervalMs = Number(process.env["BACKGROUND_WORKER_INTERVAL_MS"] ?? "5000");
  timer = setInterval(() => {
    void tradeExecutorService
      .processDueJobs(25)
      .then((results) => {
        if (results.length > 0) {
          logger.info({ processed: results.length, results }, "Background jobs processed");
        }
      })
      .catch((err) => {
        logger.error({ err }, "Background job loop failed");
      });
  }, Math.max(intervalMs, 1000));

  logger.info({ intervalMs }, "Background workers started");
}
