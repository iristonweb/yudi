import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import express from "express";
import type { AddressInfo } from "node:net";

const mocks = vi.hoisted(() => ({
  processDueJobsMock: vi.fn(),
  syncCatalogMock: vi.fn(),
}));

vi.mock("../../middleware/auth.js", () => ({
  requireAuth: (
    req: express.Request & { user?: Record<string, unknown> },
    _res: express.Response,
    next: express.NextFunction,
  ) => {
    req.user = {
      userId: 1,
      sub: "1",
      steamId: "steam-1",
      iss: "n4r-api",
      aud: "n4r-web",
      iat: 1,
      exp: 9999999999,
    };
    next();
  },
}));

vi.mock("../../middleware/admin.js", () => ({
  requireAdmin: (_req: express.Request, _res: express.Response, next: express.NextFunction) =>
    next(),
}));

vi.mock("../../modules/trading/trade-executor.service.js", () => ({
  tradeExecutorService: {
    processDueJobs: mocks.processDueJobsMock,
    markTradeCompleted: vi.fn(),
  },
}));

vi.mock("../../modules/risk/risk-engine.service.js", () => ({
  riskEngineService: {
    listOpen: vi.fn().mockResolvedValue([]),
    resolve: vi.fn(),
  },
}));

vi.mock("../../modules/catalog/steam-catalog-sync.service.js", () => ({
  steamCatalogSyncService: {
    syncCatalog: mocks.syncCatalogMock,
  },
}));

vi.mock("@workspace/db", () => ({
  db: {
    query: {
      executionJobsTable: { findMany: vi.fn().mockResolvedValue([]) },
      riskFlagsTable: { findMany: vi.fn().mockResolvedValue([]) },
      payoutRequestsTable: { findMany: vi.fn().mockResolvedValue([]) },
      supportTicketsTable: { findMany: vi.fn().mockResolvedValue([]) },
    },
    update: vi.fn(),
    insert: vi.fn(),
  },
}));

import router from "./admin.js";

async function request(
  path: string,
  init?: RequestInit,
): Promise<{ status: number; body: unknown }> {
  const app = express();
  app.use(express.json());
  app.use("/api/v1/admin", router);
  app.use(
    (
      err: unknown,
      _req: express.Request,
      res: express.Response,
      _next: express.NextFunction,
    ) => {
      const status =
        typeof err === "object" &&
        err !== null &&
        "statusCode" in err &&
        typeof (err as { statusCode?: unknown }).statusCode === "number"
          ? (err as { statusCode: number }).statusCode
          : 500;
      const message =
        typeof err === "object" &&
        err !== null &&
        "message" in err &&
        typeof (err as { message?: unknown }).message === "string"
          ? (err as { message: string }).message
          : String(err);
      res.status(status).json({ message });
    },
  );

  const server = await new Promise<import("node:http").Server>((resolve) => {
    const s = app.listen(0, () => resolve(s));
  });

  try {
    const port = (server.address() as AddressInfo).port;
    const response = await fetch(`http://127.0.0.1:${port}${path}`, init);
    return { status: response.status, body: await response.json() };
  } finally {
    await new Promise<void>((resolve, reject) => {
      server.close((err) => (err ? reject(err) : resolve()));
    });
  }
}

describe("admin routes", () => {
  beforeEach(() => {
    mocks.processDueJobsMock.mockReset();
    mocks.syncCatalogMock.mockReset();
  });

  afterEach(() => {
    vi.clearAllMocks();
  });

  it("runs executor jobs on demand", async () => {
    mocks.processDueJobsMock.mockResolvedValue([{ jobId: 1, outcome: "succeeded" }]);
    const res = await request("/api/v1/admin/executor/run", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ limit: 5 }),
    });
    expect(res.status).toBe(200);
    expect(res.body).toMatchObject({ processed: 1 });
    expect(mocks.processDueJobsMock).toHaveBeenCalledWith(5);
  });

  it("returns catalog sync metrics including inserted/updated", async () => {
    mocks.syncCatalogMock.mockResolvedValue({
      query: "",
      fetched: 80,
      upserted: 80,
      inserted: 20,
      updated: 60,
      totalCount: 1000,
      pages: 1,
    });

    const res = await request("/api/v1/admin/catalog/sync", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ query: "", count: 80, maxPages: 1 }),
    });

    expect(res.status).toBe(200);
    expect(res.body).toMatchObject({
      success: true,
      inserted: 20,
      updated: 60,
      upserted: 80,
    });
  });
});
