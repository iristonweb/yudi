import { Router, type IRouter } from "express";
import healthRouter from "./health.js";

const router: IRouter = Router();

router.get("/", (_req, res) => {
  res.json({
    service: "api",
    health: "/api/healthz",
    readiness: "/api/readyz",
    api: "/api/v1",
    favicon: "/favicon.svg",
  });
});

router.use(healthRouter);

/** Lazy-load v1 so @workspace/db is not imported until a /v1 route is hit (e.g. health works without DATABASE_URL). */
let v1Router: IRouter | undefined;
let v1Load: Promise<void> | undefined;

function loadV1(): Promise<void> {
  if (v1Router) return Promise.resolve();
  v1Load ??= import("./v1/index.js").then((mod) => {
    v1Router = mod.default;
  });
  return v1Load;
}

router.use("/v1", (req, res, next) => {
  void loadV1()
    .then(() => {
      if (!v1Router) {
        next(new Error("v1 router failed to load"));
        return;
      }
      v1Router(req, res, next);
    })
    .catch(next);
});

/** Lazy-load the cron router for the same reason as v1 (no DB import on boot). */
let cronRouter: IRouter | undefined;
let cronLoad: Promise<void> | undefined;

function loadCron(): Promise<void> {
  if (cronRouter) return Promise.resolve();
  cronLoad ??= import("./cron.js").then((mod) => {
    cronRouter = mod.default;
  });
  return cronLoad;
}

router.use("/cron", (req, res, next) => {
  void loadCron()
    .then(() => {
      if (!cronRouter) {
        next(new Error("cron router failed to load"));
        return;
      }
      cronRouter(req, res, next);
    })
    .catch(next);
});

export default router;
