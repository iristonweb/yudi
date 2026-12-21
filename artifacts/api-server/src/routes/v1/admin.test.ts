import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import express from "express";
import type { AddressInfo } from "node:net";

const mocks = vi.hoisted(() => ({
  processDueJobsMock: vi.fn(),
  syncCatalogMock: vi.fn(),
  findExecutionJobs: vi.fn(),
  findTrades: vi.fn(),
  findItem: vi.fn(),
  findPoolItems: vi.fn(),
  dbUpdate: vi.fn(),
  getPlatformUserId: vi.fn(),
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
      executionJobsTable: { findMany: mocks.findExecutionJobs },
      riskFlagsTable: { findMany: vi.fn().mockResolvedValue([]) },
      payoutRequestsTable: { findMany: vi.fn().mockResolvedValue([]) },
      supportTicketsTable: { findMany: vi.fn().mockResolvedValue([]) },
      tradesTable: { findMany: mocks.findTrades },
      itemsTable: { findFirst: mocks.findItem, findMany: mocks.findPoolItems },
    },
    update: mocks.dbUpdate,
    insert: vi.fn(),
  },
}));

vi.mock("../../modules/wallet/platform-account.service.js", () => ({
  platformAccountService: {
    getPlatformUserId: mocks.getPlatformUserId,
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
    mocks.findExecutionJobs.mockReset().mockResolvedValue([]);
    mocks.findTrades.mockReset().mockResolvedValue([]);
    mocks.findItem.mockReset();
    mocks.findPoolItems.mockReset().mockResolvedValue([]);
    mocks.dbUpdate.mockReset();
    // The platform SYSTEM account (user id 1) owns the BOT liquidity pool.
    mocks.getPlatformUserId.mockReset().mockResolvedValue(1);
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

  it("lists the platform liquidity pool with a summary", async () => {
    mocks.findPoolItems.mockResolvedValue([
      {
        id: 10,
        marketHashName: "AK-47 | Slate",
        iconUrl: null,
        condition: "FT",
        float: "0.15",
        status: "available",
        marketBasePrice: "10.00",
        updatedAt: new Date(),
      },
      {
        id: 11,
        marketHashName: "AWP | Asiimov",
        iconUrl: null,
        condition: "MW",
        float: null,
        status: "withdrawn",
        marketBasePrice: "80.00",
        updatedAt: new Date(),
      },
    ]);

    const res = await request("/api/v1/admin/bot-pool");
    expect(res.status).toBe(200);
    expect(res.body).toMatchObject({ summary: { total: 2, available: 1 } });
    expect(
      (res.body as { items: Array<{ id: number; status: string }> }).items,
    ).toEqual(
      expect.arrayContaining([
        expect.objectContaining({ id: 10, status: "available" }),
        expect.objectContaining({ id: 11, status: "withdrawn" }),
      ]),
    );
  });

  it("adds an item to the pool (ownership to SYSTEM, status available)", async () => {
    mocks.findItem.mockResolvedValue({
      id: 10,
      ownerId: 8,
      status: "withdrawn",
      marketBasePrice: "10.00",
    });
    mocks.dbUpdate.mockImplementation(() => ({
      set: () => ({
        where: () => ({
          returning: async () => [{ id: 10, ownerId: 1, status: "available" }],
        }),
      }),
    }));

    const res = await request("/api/v1/admin/bot-pool/10/add", { method: "POST" });
    expect(res.status).toBe(200);
    expect(res.body).toMatchObject({
      item: { id: 10, ownerId: 1, status: "available" },
    });
  });

  it("refuses to add an item locked by an active trade", async () => {
    mocks.findItem.mockResolvedValue({ id: 10, ownerId: 8, status: "reserved" });

    const res = await request("/api/v1/admin/bot-pool/10/add", { method: "POST" });
    expect(res.status).toBe(409);
  });

  it("refuses to add an item already in the pool", async () => {
    mocks.findItem.mockResolvedValue({ id: 10, ownerId: 1, status: "available" });

    const res = await request("/api/v1/admin/bot-pool/10/add", { method: "POST" });
    expect(res.status).toBe(409);
  });

  it("retires an available pool item", async () => {
    mocks.dbUpdate.mockImplementation(() => ({
      set: () => ({
        where: () => ({
          returning: async () => [{ id: 10, ownerId: 1, status: "withdrawn" }],
        }),
      }),
    }));

    const res = await request("/api/v1/admin/bot-pool/10/retire", {
      method: "POST",
    });
    expect(res.status).toBe(200);
    expect(res.body).toMatchObject({
      item: { id: 10, ownerId: 1, status: "withdrawn" },
    });
  });

  it("404s when retiring a non-pool item", async () => {
    mocks.dbUpdate.mockImplementation(() => ({
      set: () => ({
        where: () => ({
          returning: async () => [],
        }),
      }),
    }));

    const res = await request("/api/v1/admin/bot-pool/10/retire", {
      method: "POST",
    });
    expect(res.status).toBe(404);
  });

  it("aggregates lane health (fill/timeout rates, dead letters) on the dashboard", async () => {
    // executionJobsTable.findMany runs twice: queued jobs, then dead letters.
    mocks.findExecutionJobs
      .mockResolvedValueOnce([]) // queued
      .mockResolvedValueOnce([{ tradeId: 2 }, { tradeId: 3 }]); // dead letters
    mocks.findTrades.mockResolvedValue([
      { id: 1, tradeType: "bot", status: "completed" },
      { id: 2, tradeType: "bot", status: "expired" },
      { id: 3, tradeType: "p2p", status: "completed" },
      { id: 4, tradeType: "p2p", status: "failed" },
      { id: 5, tradeType: "p2p", status: "completed" },
    ]);

    const res = await request("/api/v1/admin/dashboard");
    expect(res.status).toBe(200);

    const lanes = (
      res.body as {
        laneHealth: Array<{
          lane: string;
          total: number;
          completed: number;
          expired: number;
          failed: number;
          deadLetter: number;
          fillRate: number | null;
          timeoutRate: number | null;
        }>;
      }
    ).laneHealth;

    const bot = lanes.find((l) => l.lane === "bot");
    expect(bot).toMatchObject({
      total: 2,
      completed: 1,
      expired: 1,
      failed: 0,
      deadLetter: 1,
      fillRate: 0.5,
      timeoutRate: 0.5,
    });
    const p2p = lanes.find((l) => l.lane === "p2p");
    expect(p2p).toMatchObject({
      total: 3,
      completed: 2,
      expired: 0,
      failed: 1,
      deadLetter: 1,
      fillRate: 0.6667,
      timeoutRate: 0,
    });
  });
});
