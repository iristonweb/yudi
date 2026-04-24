import type { NextFunction, Request, Response } from "express";

const requestCounters = new Map<string, number>();
const statusCounters = new Map<string, number>();
const startedAt = Date.now();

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
    uptimeSeconds: Math.floor((Date.now() - startedAt) / 1000),
    requestsByRoute: Object.fromEntries(requestCounters),
    responsesByStatus: Object.fromEntries(statusCounters),
  };
}

export function renderPrometheusMetrics(): string {
  const lines: string[] = [
    "# HELP yudi_api_uptime_seconds API process uptime in seconds",
    "# TYPE yudi_api_uptime_seconds gauge",
    `yudi_api_uptime_seconds ${Math.floor((Date.now() - startedAt) / 1000)}`,
    "# HELP yudi_api_requests_total Total requests by route",
    "# TYPE yudi_api_requests_total counter",
  ];
  for (const [route, value] of requestCounters) {
    const escaped = route.replace(/"/g, '\\"');
    lines.push(`yudi_api_requests_total{route="${escaped}"} ${value}`);
  }
  lines.push("# HELP yudi_api_responses_total Total responses by method/status");
  lines.push("# TYPE yudi_api_responses_total counter");
  for (const [status, value] of statusCounters) {
    const escaped = status.replace(/"/g, '\\"');
    lines.push(`yudi_api_responses_total{key="${escaped}"} ${value}`);
  }
  return `${lines.join("\n")}\n`;
}
