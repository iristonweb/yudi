import "./load-env.js";
import app from "./app.js";
import { logger } from "./lib/logger.js";
import { isVercelRuntime } from "./runtime.js";
import { validateCriticalEnv } from "./config/validate-env.js";
import { startBackgroundWorkers } from "./modules/trading/background-workers.js";

validateCriticalEnv();

// Vercel: default export is the Express app (see Express on Vercel). Local/Docker: `node dist/index.mjs`.
// Only call listen() when we have PORT and are not on Vercel. If system env is stripped so isVercelRuntime()
// is false but PORT is unset (typical serverless), do not throw in production — export app only.
if (!isVercelRuntime()) {
  startBackgroundWorkers();
  const rawPort = process.env["PORT"];

  if (rawPort) {
    const port = Number(rawPort);

    if (Number.isNaN(port) || port <= 0) {
      throw new Error(`Invalid PORT value: "${rawPort}"`);
    }

    app
      .listen(port, () => {
        logger.info({ port }, "Server listening");
      })
      .on("error", (err: Error) => {
        logger.error({ err }, "Error listening on port");
        process.exit(1);
      });
  } else if (process.env["NODE_ENV"] !== "production") {
    throw new Error(
      "PORT environment variable is required but was not provided.",
    );
  }
}

export default app;
