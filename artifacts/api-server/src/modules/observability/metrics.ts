import type { NextFunction, Request, Response } from "express";

const requestCounters = new Map<string, number>();
const statusCounters = new Map<string, number>();

export function metricsMiddleware(req: Request, res: Response, next: NextFunction): void {
  const start = Date.now();
  const routeKey = `${req.method} ${req.path}`;
  requestCounters.set(routeKey, (requestCounters.get(routeKey) ?? 0) + 1);

  res.on("finish", () => {
    const statusKey = `${req.method} ${res.statusCode}`;
    statusCounters.set(statusKey, (statusCounters.get(statusKey) ?? 0) + 1);
    const elapsed = Date.now() - start;
    const timingKey = `${routeKey}::slow`;
    if (elapsed > 1000) {
      requestCounters.set(timingKey, (requestCounters.get(timingKey) ?? 0) + 1);
    }
  });

  next();
}

export function getMetricsSnapshot() {
  return {
    requestsByRoute: Object.fromEntries(requestCounters),
    responsesByStatus: Object.fromEntries(statusCounters),
  };
}
