import type { IncomingMessage, ServerResponse } from "http";
import express, { type Express } from "express";
import cors from "cors";
import { pinoHttp } from "pino-http";
import router from "./routes/index.js";
import { logger } from "./lib/logger.js";
import { errorHandler } from "./core/error-handler.js";
import { isVercelRuntime } from "./runtime.js";

const app: Express = express();

if (isVercelRuntime()) {
  app.set("trust proxy", true);
}

// pino-http can break some serverless runtimes (worker threads); skip on Vercel.
if (!isVercelRuntime()) {
  app.use(
    pinoHttp({
      logger,
      serializers: {
        req(req: IncomingMessage) {
          return {
            id: req.id,
            method: req.method,
            url: req.url?.split("?")[0],
          };
        },
        res(res: ServerResponse) {
          return {
            statusCode: res.statusCode,
          };
        },
      },
    }),
  );
}

app.use(
  cors({
    origin: true,
    credentials: true,
  }),
);

app.use(express.json({ limit: "1mb" }));
app.use(express.urlencoded({ extended: true }));

app.get("/", (_req, res) => {
  res.json({
    service: "yudi-api",
    health: "/api/healthz",
    api: "/api/v1",
    favicon: "/favicon.svg",
  });
});

app.use("/api", router);

app.use(errorHandler);

export default app;
