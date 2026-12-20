import { beforeEach, describe, expect, it, vi } from "vitest";

const mocks = vi.hoisted(() => ({
  findAccount: vi.fn(),
  findLedgerEntry: vi.fn(),
  transaction: vi.fn(),
}));

vi.mock("@workspace/db", () => ({
  db: {
    query: {
      walletAccountsTable: {
        findFirst: mocks.findAccount,
      },
      walletLedgerEntriesTable: {
        findFirst: mocks.findLedgerEntry,
      },
    },
    transaction: mocks.transaction,
  },
}));

import { walletService } from "./wallet.service.js";

/**
 * Drizzle-like tx mock: chains update()/insert() and records every call so
 * assertions can inspect which balances moved and what hit the ledger.
 */
function makeTx(
  updateReturning: Array<Record<string, string>> = [
    { availableBalance: "9.20", holdBalance: "10.80" },
  ],
) {
  const captured = {
    setArgs: [] as Array<Record<string, unknown>>,
    insertArgs: [] as Array<Record<string, unknown>>,
  };
  return {
    captured,
    update: () => ({
      set: (arg: Record<string, unknown>) => {
        captured.setArgs.push(arg);
        return {
          where: () => ({
            returning: () => updateReturning,
            }),
          };
        },
      }),
    insert: () => ({
      values: (arg: Record<string, unknown>) => {
        captured.insertArgs.push(arg);
        return {};
      },
    }),
  };
}

const account = {
  id: 11,
  userId: 7,
  accountType: "main" as const,
  currency: "USD" as const,
  availableBalance: "20.00",
  holdBalance: "0.00",
  updatedReason: null,
  createdAt: new Date(),
  updatedAt: new Date(),
};

describe("WalletService trade hold lifecycle", () => {
  let last: ReturnType<typeof makeTx>;

  beforeEach(() => {
    mocks.findAccount.mockReset().mockResolvedValue(account);
    mocks.findLedgerEntry.mockReset().mockResolvedValue(null);
    mocks.transaction.mockReset().mockImplementation(
      async (handler: (tx: ReturnType<typeof makeTx>) => Promise<unknown>) => {
        last = makeTx();
        return handler(last);
      },
    );
  });

  it("placeTradeHold moves available → hold and writes the hold marker entry", async () => {
    await walletService.placeTradeHold({
      userId: 7,
      amount: 10.8,
      tradeId: 42,
    });

    expect(mocks.transaction).toHaveBeenCalledTimes(1);
    // Both balances move in the SAME conditional UPDATE (atomic against races).
    expect(Object.keys(last.captured.setArgs[0]!)).toEqual(
      expect.arrayContaining(["availableBalance", "holdBalance"]),
    );
    // The ledger entry is the same debit kind a purchase always wrote, but
    // the dedicated reference marks the trade as hold-based (the discriminator
    // settlement/refunds rely on).
    expect(last.captured.insertArgs[0]).toEqual({
      accountId: 11,
      direction: "debit",
      kind: "trade_purchase",
      amount: "10.80",
      referenceId: "trade-hold-42",
      metadata: "trade hold placement",
      tradeId: 42,
    });
  });

  it("placeTradeHold rejects amounts above the available balance", async () => {
    mocks.findAccount.mockResolvedValue({ ...account, availableBalance: "1.00" });

    await expect(
      walletService.placeTradeHold({ userId: 7, amount: 10.8, tradeId: 42 }),
    ).rejects.toMatchObject({ code: "INSUFFICIENT_FUNDS", statusCode: 409 });
    expect(mocks.transaction).not.toHaveBeenCalled();
  });

  it("placeTradeHold loses safely when the conditional update misses", async () => {
    mocks.transaction.mockImplementation(
      async (handler: (tx: ReturnType<typeof makeTx>) => Promise<unknown>) => {
        last = makeTx([]);
        return handler(last);
      },
    );

    await expect(
      walletService.placeTradeHold({ userId: 7, amount: 10.8, tradeId: 42 }),
    ).rejects.toMatchObject({ code: "INSUFFICIENT_FUNDS", statusCode: 409 });
    expect(last.captured.insertArgs).toEqual([]);
  });

  it("settleTradeHold is a no-op for legacy trades (no hold entry)", async () => {
    mocks.findLedgerEntry.mockResolvedValue(null);

    await expect(
      walletService.settleTradeHold({ userId: 7, amount: 10.8, tradeId: 42 }),
    ).resolves.toBe(false);
    expect(mocks.transaction).not.toHaveBeenCalled();
  });

  it("settleTradeHold drains the hold without touching available or the ledger", async () => {
    mocks.findLedgerEntry.mockResolvedValue({ id: 900 });

    await expect(
      walletService.settleTradeHold({ userId: 7, amount: 10.8, tradeId: 42 }),
    ).resolves.toBe(true);

    const setArg = last.captured.setArgs[0]!;
    expect(Object.keys(setArg)).toEqual(expect.arrayContaining(["holdBalance"]));
    expect(Object.keys(setArg)).not.toContain("availableBalance");
    expect(last.captured.insertArgs).toEqual([]);
  });

  it("settleTradeHold refuses settlement when the hold is gone (integrity)", async () => {
    mocks.findLedgerEntry.mockResolvedValue({ id: 900 });
    mocks.transaction.mockImplementation(
      async (handler: (tx: ReturnType<typeof makeTx>) => Promise<unknown>) => {
        last = makeTx([]);
        return handler(last);
      },
    );

    await expect(
      walletService.settleTradeHold({ userId: 7, amount: 10.8, tradeId: 42 }),
    ).rejects.toMatchObject({ code: "HOLD_BALANCE_MISSING", statusCode: 409 });
  });

  it("refundTradeFunds credits legacy trades exactly as before holds", async () => {
    mocks.findLedgerEntry.mockResolvedValue(null);

    await walletService.refundTradeFunds({
      userId: 7,
      amount: 10.8,
      tradeId: 42,
      referenceId: "trade-expiry-refund-42",
      metadata: "expired trade refund",
    });

    // Legacy path: plain credit — only availableBalance moves, no hold drain.
    expect(Object.keys(last.captured.setArgs[0]!)).not.toContain("holdBalance");
    expect(last.captured.insertArgs[0]).toEqual({
      accountId: 11,
      direction: "credit",
      kind: "hold_release",
      amount: "10.80",
      referenceId: "trade-expiry-refund-42",
      metadata: "expired trade refund",
      tradeId: 42,
    });
  });

  it("refundTradeFunds releases the hold back to available for hold-based trades", async () => {
    mocks.findLedgerEntry.mockResolvedValue({ id: 900 });

    await walletService.refundTradeFunds({
      userId: 7,
      amount: 10.8,
      tradeId: 42,
      referenceId: "trade-steam-fail-refund-42",
      metadata: "Steam offer declined — buyer refund",
    });

    expect(Object.keys(last.captured.setArgs[0]!)).toEqual(
      expect.arrayContaining(["availableBalance", "holdBalance"]),
    );
    expect(last.captured.insertArgs[0]).toEqual({
      accountId: 11,
      direction: "credit",
      kind: "hold_release",
      amount: "10.80",
      referenceId: "trade-steam-fail-refund-42",
      metadata: "Steam offer declined — buyer refund",
      tradeId: 42,
    });
  });

  it("refundTradeFunds refuses to mint credit when the hold is missing", async () => {
    mocks.findLedgerEntry.mockResolvedValue({ id: 900 });
    mocks.transaction.mockImplementation(
      async (handler: (tx: ReturnType<typeof makeTx>) => Promise<unknown>) => {
        last = makeTx([]);
        return handler(last);
      },
    );

    await expect(
      walletService.refundTradeFunds({
        userId: 7,
        amount: 10.8,
        tradeId: 42,
        referenceId: "trade-expiry-refund-42",
      }),
    ).rejects.toMatchObject({ code: "HOLD_BALANCE_MISSING", statusCode: 409 });
    expect(last.captured.insertArgs).toEqual([]);
  });

  it("rejects non-positive amounts on every hold operation", async () => {
    await expect(
      walletService.placeTradeHold({ userId: 7, amount: 0, tradeId: 42 }),
    ).rejects.toMatchObject({ code: "INVALID_AMOUNT" });
    await expect(
      walletService.settleTradeHold({ userId: 7, amount: -1, tradeId: 42 }),
    ).rejects.toMatchObject({ code: "INVALID_AMOUNT" });
    await expect(
      walletService.refundTradeFunds({
        userId: 7,
        amount: 0,
        tradeId: 42,
        referenceId: "trade-expiry-refund-42",
      }),
    ).rejects.toMatchObject({ code: "INVALID_AMOUNT" });
  });
});
