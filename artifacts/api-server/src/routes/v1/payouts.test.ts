import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import express from "express";
import type { AddressInfo } from "node:net";

const mocks = vi.hoisted(() => ({
  payoutFindManyMock: vi.fn(),
  debitAvailableMock: vi.fn(),
  insertValuesMock: vi.fn(),
  insertReturningMock: vi.fn(),
}));

vi.mock("../../middleware/auth.js", () => ({
  requireAuth: (
    req: express.Request & { user?: Record<string, unknown> },
    _res: express.Response,
    next: express.NextFunction,
  ) => {
    req.user = {
      userId: 7,
      sub: "7",
      steamId: "steam-7",
      iss: "n4r-api",
      aud: "n4r-web",
      iat: 1,
      exp: 9999999999,
    };
    next();
  },
}));

vi.mock("../../middleware/risk-signal.js", () => ({
  captureRiskSignal: (
    _req: express.Request,
    _res: express.Response,
    next: express.NextFunction,
  ) => next(),
}));

vi.mock("../../modules/wallet/wallet.service.js", () => ({
  walletService: {
    debitAvailable: mocks.debitAvailableMock,
  },
}));

vi.mock("@workspace/db", () => ({
  db: {
    query: {
      payoutRequestsTable: {
        findMany: mocks.payoutFindManyMock,
      },
    },
    insert: () => ({
      values: mocks.insertValuesMock,
    }),
  },
}));

import router from "./payouts.js";

async function request(
  path: string,
  init?: RequestInit,
): Promise<{ status: number; body: unknown }> {
  const app = express();
  app.use(express.json());
  app.use("/api/v1/payouts", router);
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

describe("payout routes", () => {
  beforeEach(() => {
    mocks.payoutFindManyMock.mockReset();
    mocks.debitAvailableMock.mockReset();
    mocks.insertValuesMock.mockReset();
    mocks.insertReturningMock.mockReset();
    mocks.insertValuesMock.mockReturnValue({
      returning: mocks.insertReturningMock,
    });
  });

  afterEach(() => {
    vi.clearAllMocks();
  });

  it("returns validation error for invalid payout method", async () => {
    const res = await request("/api/v1/payouts", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({
        method: "bank",
        amount: 100,
        destinationMasked: "****1234",
      }),
    });

    expect(res.status).toBe(422);
  });

  it("creates payout request and debits wallet", async () => {
    mocks.insertReturningMock.mockResolvedValue([
      {
        id: 1,
        method: "card",
        status: "queued",
        amount: "10.00",
        destinationMasked: "****1234",
        createdAt: new Date("2026-01-01T00:00:00Z"),
      },
    ]);

    const res = await request("/api/v1/payouts", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({
        method: "card",
        amount: 10,
        destinationMasked: "****1234",
      }),
    });

    expect(res.status).toBe(201);
    expect(mocks.debitAvailableMock).toHaveBeenCalledTimes(1);
    expect(res.body).toMatchObject({
      id: 1,
      method: "card",
      status: "queued",
      amount: 10,
    });
  });
});
