import type { IncomingMessage, ServerResponse } from "http";
import { randomUUID } from "crypto";
import express, { type Express } from "express";
import cors from "cors";
import cookieParser from "cookie-parser";
import { pinoHttp } from "pino-http";
import router from "./routes/index.js";
import { logger } from "./lib/logger.js";
import { errorHandler } from "./core/error-handler.js";
import { isVercelRuntime } from "./runtime.js";
import { metricsMiddleware } from "./modules/observability/metrics.js";

const app: Express = express();
const frontendOrigin = process.env.FRONTEND_URL?.trim();
const previewOriginPattern = process.env.CORS_PREVIEW_ORIGIN_REGEX?.trim();

if (isVercelRuntime() || process.env.TRUST_PROXY === "true") {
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

app.use((req, res, next) => {
  const requestIdHeader = req.headers["x-request-id"];
  const requestId =
    typeof requestIdHeader === "string" && requestIdHeader.trim()
      ? requestIdHeader
      : randomUUID();
  req.headers["x-request-id"] = requestId;
  res.setHeader("x-request-id", requestId);
  next();
});

app.use(
  cors({
    origin(origin, callback) {
      if (!origin) {
        callback(null, true);
        return;
      }

      if (frontendOrigin && origin === frontendOrigin) {
        callback(null, true);
        return;
      }

      if (previewOriginPattern) {
        try {
          const regex = new RegExp(previewOriginPattern);
          if (regex.test(origin)) {
            callback(null, true);
            return;
          }
        } catch (err) {
          logger.warn(
            { err, previewOriginPattern },
            "Invalid CORS_PREVIEW_ORIGIN_REGEX",
          );
        }
      }

      callback(new Error("CORS origin denied"));
    },
    credentials: true,
  }),
);

app.use((_req, res, next) => {
  res.setHeader("X-Frame-Options", "DENY");
  res.setHeader("X-Content-Type-Options", "nosniff");
  res.setHeader("Referrer-Policy", "strict-origin-when-cross-origin");
  res.setHeader("X-DNS-Prefetch-Control", "off");
  if (process.env.NODE_ENV === "production") {
    res.setHeader("Strict-Transport-Security", "max-age=15552000; includeSubDomains");
  }
  next();
});
app.use(cookieParser());
app.use(express.json({ limit: "1mb" }));
app.use(express.urlencoded({ extended: true, limit: "128kb" }));
app.use(metricsMiddleware);

app.get("/", (_req, res) => {
  res.json({
    service: "yudi-api",
    health: "/api/healthz",
    readiness: "/api/readyz",
    api: "/api/v1",
    favicon: "/favicon.svg",
  });
});

app.use("/api", router);

app.use(errorHandler);

export default app;
