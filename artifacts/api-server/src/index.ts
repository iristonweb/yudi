import "./load-env";
import app from "./app";
import { logger } from "./lib/logger";
import { isVercelRuntime } from "./runtime";

// Vercel: default export is the Express app (see Express on Vercel). Local/Docker: `node dist/index.mjs`.
if (!isVercelRuntime()) {
  const rawPort = process.env["PORT"];

  if (!rawPort) {
    throw new Error(
      "PORT environment variable is required but was not provided.",
    );
  }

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
}

export default app;
