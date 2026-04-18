import "./load-env.js";
import app from "./app.js";
import { logger } from "./lib/logger.js";
import { isVercelRuntime } from "./runtime.js";

// #region agent log
fetch("http://127.0.0.1:7554/ingest/378239b9-4214-45f3-adf5-b28e5cc40815", {
  method: "POST",
  headers: {
    "Content-Type": "application/json",
    "X-Debug-Session-Id": "2b1975",
  },
  body: JSON.stringify({
    sessionId: "2b1975",
    location: "index.ts:boot",
    message: "index module loaded after imports",
    data: {
      vercel: process.env["VERCEL"],
      vercelEnv: process.env["VERCEL_ENV"],
      nodeEnv: process.env["NODE_ENV"],
    },
    timestamp: Date.now(),
    hypothesisId: "H0",
    runId: "boot",
  }),
}).catch(() => {});
console.log(
  JSON.stringify({
    sessionId: "2b1975",
    _debug: "2b1975",
    location: "index.ts:boot",
    message: "index module loaded",
    hypothesisId: "H0",
  }),
);
// #endregion

// Vercel: default export is the Express app (see Express on Vercel). Local/Docker: `node dist/index.mjs`.
// Only call listen() when we have PORT and are not on Vercel. If system env is stripped so isVercelRuntime()
// is false but PORT is unset (typical serverless), do not throw in production — export app only.
if (!isVercelRuntime()) {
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
