import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import express from "express";
import type { AddressInfo } from "node:net";

const mocks = vi.hoisted(() => ({
  sweepTrades: vi.fn(),
  processDueJobs: vi.fn(),
  sweepWithdrawals: vi.fn(),
  reconcileTrades: vi.fn(),
  reconcileWithdrawals: vi.fn(),
}));

vi.mock("../modules/trading/trade-executor.service.js", () => ({
  tradeExecutorService: { processDueJobs: mocks.processDueJobs },
}));

vi.mock("../modules/trading/trade-expiry.service.js", () => ({
  tradeExpiryService: { sweepExpiredTrades: mocks.sweepTrades },
}));

vi.mock("../modules/withdrawals/withdrawal-sweep.service.js", () => ({
  withdrawalSweepService: { sweepOverdueWithdrawals: mocks.sweepWithdrawals },
}));

vi.mock("../modules/steam/offer-reconciliation.service.js", () => ({
  offerReconciliationService: {
    reconcileDueTrades: mocks.reconcileTrades,
    reconcileDueWithdrawals: mocks.reconcileWithdrawals,
  },
}));

import cronRouter from "./cron.js";

const savedEnv: Record<string, string | undefined> = {};

beforeEach(() => {
  for (const key of ["NODE_ENV", "CRON_SECRET"]) {
    savedEnv[key] = process.env[key];
  }
  mocks.sweepTrades.mockReset().mockResolvedValue({ expired: 2, refunded: 2 });
  mocks.processDueJobs.mockReset().mockResolvedValue([
    { jobId: 1, outcome: "succeeded" },
  ]);
  mocks.sweepWithdrawals.mockReset().mockResolvedValue(1);
  mocks.reconcileTrades
    .mockReset()
    .mockResolvedValue({ completed: 1, failed: 0, escrowExtended: 0, waiting: 0, unknown: 0 });
  mocks.reconcileWithdrawals
    .mockReset()
    .mockResolvedValue({ completed: 1, failed: 0, waiting: 0, unknown: 0 });
});

afterEach(() => {
  for (const [key, value] of Object.entries(savedEnv)) {
    if (value === undefined) {
      delete process.env[key];
    } else {
      process.env[key] = value;
    }
  }
});

async function callSweep(
  headers: Record<string, string> = {},
): Promise<{ status: number; body: Record<string, unknown> }> {
  const app = express();
  app.use("/api/cron", cronRouter);

  const server = await new Promise<import("node:http").Server>((resolve) => {
    const s = app.listen(0, () => resolve(s));
  });

  try {
    const port = (server.address() as AddressInfo).port;
    const response = await fetch(`http://127.0.0.1:${port}/api/cron/sweep`, {
      headers,
      redirect: "manual",
    });
    let body: Record<string, unknown> = {};
    try {
      body = (await response.json()) as Record<string, unknown>;
    } catch {
      body = {};
    }
    return { status: response.status, body };
  } finally {
    await new Promise<void>((resolve, reject) => {
      server.close((err) => (err ? reject(err) : resolve()));
    });
  }
}

describe("GET /api/cron/sweep", () => {
  it("rejects anonymous calls in production without a configured secret", async () => {
    process.env.NODE_ENV = "production";
    delete process.env.CRON_SECRET;

    const r = await callSweep();

    expect(r.status).toBe(401);
    expect(r.body.code).toBe("CRON_UNAUTHORIZED");
    expect(mocks.sweepTrades).not.toHaveBeenCalled();
  });

  it("rejects an invalid bearer token", async () => {
    process.env.NODE_ENV = "production";
    process.env.CRON_SECRET = "correct-horse-battery";

    const r = await callSweep({ Authorization: "Bearer wrong-token" });

    expect(r.status).toBe(401);
    expect(mocks.sweepTrades).not.toHaveBeenCalled();
  });

  it("runs the full sweep with the correct Vercel cron bearer token", async () => {
    process.env.NODE_ENV = "production";
    process.env.CRON_SECRET = "correct-horse-battery";

    const r = await callSweep({ Authorization: "Bearer correct-horse-battery" });

    expect(r.status).toBe(200);
    expect(r.body).toEqual({
      ok: true,
      expiredTrades: 2,
      refundedTrades: 2,
      verifiedTrades: 1,
      steamFailedTrades: 0,
      processedJobs: 1,
      sweptWithdrawals: 1,
      verifiedWithdrawals: 1,
      steamFailedWithdrawals: 0,
    });
    expect(mocks.sweepTrades).toHaveBeenCalledWith(200);
    expect(mocks.processDueJobs).toHaveBeenCalledWith(50);
    expect(mocks.sweepWithdrawals).toHaveBeenCalledWith(200);
    expect(mocks.reconcileTrades).toHaveBeenCalledWith(25);
    expect(mocks.reconcileWithdrawals).toHaveBeenCalledWith(25);
  });

  it("stays open outside production when no secret is configured (dev ergonomics)", async () => {
    process.env.NODE_ENV = "development";
    delete process.env.CRON_SECRET;

    const r = await callSweep();

    expect(r.status).toBe(200);
    expect(r.body.ok).toBe(true);
  });
});
