import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import express from "express";
import type { AddressInfo } from "node:net";

const mocks = vi.hoisted(() => ({
  getSnapshotMock: vi.fn(),
  ensureMainAccountMock: vi.fn(),
  findManyLedgerMock: vi.fn(),
  findManyAccountsMock: vi.fn(),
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

vi.mock("../../modules/wallet/wallet.service.js", () => ({
  walletService: {
    getSnapshot: mocks.getSnapshotMock,
    ensureMainAccount: mocks.ensureMainAccountMock,
  },
}));

vi.mock("@workspace/db", () => ({
  db: {
    query: {
      walletLedgerEntriesTable: {
        findMany: mocks.findManyLedgerMock,
      },
      walletAccountsTable: {
        findMany: mocks.findManyAccountsMock,
      },
    },
  },
}));

import router from "./wallet.js";

async function request(pathname: string): Promise<{ status: number; body: unknown }> {
  const app = express();
  app.use(express.json());
  app.use("/api/v1/wallet", router);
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
    const response = await fetch(`http://127.0.0.1:${port}${pathname}`);
    return {
      status: response.status,
      body: await response.json(),
    };
  } finally {
    await new Promise<void>((resolve, reject) => {
      server.close((err) => (err ? reject(err) : resolve()));
    });
  }
}

describe("wallet routes", () => {
  beforeEach(() => {
    mocks.getSnapshotMock.mockReset();
    mocks.ensureMainAccountMock.mockReset();
    mocks.findManyLedgerMock.mockReset();
    mocks.findManyAccountsMock.mockReset();
  });

  afterEach(() => {
    vi.clearAllMocks();
  });

  it("returns wallet balance snapshot", async () => {
    mocks.getSnapshotMock.mockResolvedValue({
      accountId: 1,
      currency: "USD",
      availableBalance: 120.5,
      holdBalance: 10,
    });

    const response = await request("/api/v1/wallet/balance");
    expect(response.status).toBe(200);
    expect(response.body).toMatchObject({
      accountId: 1,
      currency: "USD",
      availableBalance: 120.5,
      holdBalance: 10,
    });
  });

  it("rejects unsupported currency", async () => {
    const response = await request("/api/v1/wallet/balance?currency=EUR");
    expect(response.status).toBe(422);
  });
});
