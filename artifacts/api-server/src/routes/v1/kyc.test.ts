import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import express from "express";
import type { AddressInfo } from "node:net";

const mocks = vi.hoisted(() => ({
  findManyMock: vi.fn(),
  txInsertValuesMock: vi.fn(),
  txInsertReturningMock: vi.fn(),
  txUpdateSetMock: vi.fn(),
  txUpdateWhereMock: vi.fn(),
  transactionMock: vi.fn(),
}));

vi.mock("../../middleware/auth.js", () => ({
  requireAuth: (
    req: express.Request & { user?: Record<string, unknown> },
    _res: express.Response,
    next: express.NextFunction,
  ) => {
    req.user = {
      userId: 9,
      sub: "9",
      steamId: "steam-9",
      iss: "n4r-api",
      aud: "n4r-web",
      iat: 1,
      exp: 9999999999,
    };
    next();
  },
}));

vi.mock("@workspace/db", () => ({
  db: {
    query: {
      kycReviewsTable: {
        findMany: mocks.findManyMock,
      },
    },
    transaction: mocks.transactionMock,
  },
}));

import router from "./kyc.js";

async function request(
  path: string,
  init?: RequestInit,
): Promise<{ status: number; body: unknown }> {
  const app = express();
  app.use(express.json());
  app.use("/api/v1/kyc", router);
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

describe("kyc routes", () => {
  beforeEach(() => {
    mocks.findManyMock.mockReset();
    mocks.txInsertValuesMock.mockReset();
    mocks.txInsertReturningMock.mockReset();
    mocks.txUpdateSetMock.mockReset();
    mocks.txUpdateWhereMock.mockReset();
    mocks.transactionMock.mockReset();
  });

  afterEach(() => {
    vi.clearAllMocks();
  });

  it("validates submit payload", async () => {
    const res = await request("/api/v1/kyc/submit", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ documentType: "passport" }),
    });
    expect(res.status).toBe(422);
  });

  it("submits kyc and updates user status", async () => {
    mocks.txInsertValuesMock.mockReturnValue({
      returning: mocks.txInsertReturningMock,
    });
    mocks.txInsertReturningMock.mockResolvedValue([
      {
        id: 3,
        status: "submitted",
        documentType: "passport",
        documentRef: "doc-1",
        createdAt: new Date("2026-01-01T00:00:00Z"),
      },
    ]);
    mocks.txUpdateSetMock.mockReturnValue({ where: mocks.txUpdateWhereMock });
    mocks.txUpdateWhereMock.mockResolvedValue([]);
    mocks.transactionMock.mockImplementation(async (fn: (tx: unknown) => Promise<unknown>) =>
      fn({
        insert: () => ({ values: mocks.txInsertValuesMock }),
        update: () => ({ set: mocks.txUpdateSetMock }),
      }),
    );

    const res = await request("/api/v1/kyc/submit", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ documentType: "passport", documentRef: "doc-1" }),
    });
    expect(res.status).toBe(201);
    expect(res.body).toMatchObject({ id: 3, status: "submitted", documentType: "passport" });
  });
});
