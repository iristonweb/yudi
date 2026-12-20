import { beforeEach, describe, expect, it, vi } from "vitest";

const mocks = vi.hoisted(() => ({
  findTrade: vi.fn(),
  transaction: vi.fn(),
  creditAvailable: vi.fn(),
  settleTradeHold: vi.fn(),
  notify: vi.fn(),
  getPlatformUserId: vi.fn(),
}));

vi.mock("@workspace/db", () => ({
  db: {
    query: {
      tradesTable: {
        findFirst: mocks.findTrade,
      },
    },
    transaction: mocks.transaction,
  },
}));

vi.mock("../wallet/wallet.service.js", () => ({
  walletService: {
    creditAvailable: mocks.creditAvailable,
    settleTradeHold: mocks.settleTradeHold,
  },
}));

vi.mock("../wallet/platform-account.service.js", () => ({
  platformAccountService: {
    getPlatformUserId: mocks.getPlatformUserId,
  },
}));

vi.mock("../notifications/notification.service.js", () => ({
  notificationService: {
    notify: mocks.notify,
  },
}));

import { tradeExecutorService } from "./trade-executor.service.js";

interface TxOptions {
  tradeUpdateReturning?: Array<{ id: number }>;
}

function makeTx(options: TxOptions = {}) {
  return {
    update: () => ({
      set: () => ({
        where: () => ({
          returning: () => options.tradeUpdateReturning ?? [{ id: 42 }],
        }),
      }),
    }),
    insert: () => ({
      values: () => ({}),
    }),
  };
}

const baseTrade = {
  id: 42,
  buyerId: 7,
  sellerId: 9,
  itemId: 100,
  tradeType: "bot" as const,
  status: "offer_sent" as const,
  basePrice: "10.00",
  liquidityFee: "0.30",
  spread: "0.50",
  totalPrice: "10.80",
  steamTradeOfferId: "SIM-42-1",
  botSteamId: null,
  idempotencyKey: "idem-key-42",
  expiresAt: new Date(),
  completedAt: null,
  createdAt: new Date(),
  updatedAt: new Date(),
};

describe("TradeExecutorService.markTradeCompleted", () => {
  beforeEach(() => {
    mocks.findTrade.mockReset();
    mocks.transaction.mockReset();
    mocks.creditAvailable.mockReset();
    mocks.settleTradeHold.mockReset().mockResolvedValue(true);
    mocks.notify.mockReset();
    mocks.getPlatformUserId.mockReset();
    mocks.transaction.mockImplementation(
      async (handler: (tx: ReturnType<typeof makeTx>) => Promise<unknown>) =>
        handler(makeTx()),
    );
    mocks.getPlatformUserId.mockResolvedValue(1);
    mocks.creditAvailable.mockResolvedValue(undefined);
    mocks.notify.mockResolvedValue(undefined);
  });

  it("rejects confirming a pending trade (money-printer guard)", async () => {
    mocks.findTrade.mockResolvedValue({ ...baseTrade, status: "pending" });

    await expect(tradeExecutorService.markTradeCompleted(42)).rejects.toMatchObject(
      {
        code: "TRADE_NOT_CONFIRMABLE",
        statusCode: 409,
      },
    );
    expect(mocks.creditAvailable).not.toHaveBeenCalled();
    expect(mocks.settleTradeHold).not.toHaveBeenCalled();
  });

  it("returns the trade unchanged when already completed (idempotent)", async () => {
    const completed = { ...baseTrade, status: "completed" as const };
    mocks.findTrade.mockResolvedValue(completed);

    const result = await tradeExecutorService.markTradeCompleted(42);

    expect(result).toBe(completed);
    expect(mocks.creditAvailable).not.toHaveBeenCalled();
    expect(mocks.settleTradeHold).not.toHaveBeenCalled();
    expect(mocks.notify).not.toHaveBeenCalled();
  });

  it("returns null for a missing trade", async () => {
    mocks.findTrade.mockResolvedValue(undefined);

    expect(await tradeExecutorService.markTradeCompleted(999)).toBeNull();
  });

  it("splits settlement: seller gets basePrice, platform captures the fee", async () => {
    mocks.findTrade.mockResolvedValue(baseTrade);

    const result = await tradeExecutorService.markTradeCompleted(42);

    expect(result).toBe(baseTrade);
    // Hold-based trades drain the buyer's hold inside the completion
    // transaction (legacy trades return false inside — no-op).
    expect(mocks.settleTradeHold).toHaveBeenCalledWith(
      expect.objectContaining({ userId: 7, amount: 10.8, tradeId: 42 }),
    );
    expect(mocks.creditAvailable).toHaveBeenCalledTimes(2);

    expect(mocks.creditAvailable).toHaveBeenNthCalledWith(
      1,
      expect.objectContaining({
        userId: 9,
        amount: 10,
        kind: "trade_sale_hold",
        referenceId: "trade-sale-42",
      }),
    );
    expect(mocks.creditAvailable).toHaveBeenNthCalledWith(
      2,
      expect.objectContaining({
        userId: 1,
        amount: 0.8,
        kind: "fee",
        referenceId: "platform-fee-42",
      }),
    );

    expect(mocks.notify).toHaveBeenCalledTimes(1);
    expect(mocks.notify).toHaveBeenCalledWith(
      expect.objectContaining({ userId: 9, title: "Trade completed" }),
    );
  });

  it("settles a platform-owned item (no seller) fully to the platform", async () => {
    mocks.findTrade.mockResolvedValue({ ...baseTrade, sellerId: null });

    await tradeExecutorService.markTradeCompleted(42);

    expect(mocks.creditAvailable).toHaveBeenCalledTimes(2);
    expect(mocks.creditAvailable).toHaveBeenNthCalledWith(
      1,
      expect.objectContaining({
        userId: 1,
        amount: 10,
        referenceId: "trade-sale-42",
      }),
    );
    expect(mocks.creditAvailable).toHaveBeenNthCalledWith(
      2,
      expect.objectContaining({
        userId: 1,
        amount: 0.8,
        referenceId: "platform-fee-42",
      }),
    );
    // No seller exists → no user notification on the settlement path.
    expect(mocks.notify).not.toHaveBeenCalled();
  });

  it("does not settle when a concurrent caller completed the trade first", async () => {
    const completed = { ...baseTrade, status: "completed" as const };
    mocks.findTrade
      .mockResolvedValueOnce(baseTrade) // initial read: still offer_sent
      .mockResolvedValueOnce(completed); // re-read after losing the CAS
    mocks.transaction.mockImplementation(
      async (handler: (tx: ReturnType<typeof makeTx>) => Promise<unknown>) =>
        handler(makeTx({ tradeUpdateReturning: [] })),
    );

    const result = await tradeExecutorService.markTradeCompleted(42);

    expect(result).toBe(completed);
    expect(mocks.creditAvailable).not.toHaveBeenCalled();
    expect(mocks.settleTradeHold).not.toHaveBeenCalled();
    expect(mocks.notify).not.toHaveBeenCalled();
  });
});
