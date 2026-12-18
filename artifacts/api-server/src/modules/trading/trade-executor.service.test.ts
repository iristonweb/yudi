import { beforeEach, describe, expect, it, vi } from "vitest";

const mocks = vi.hoisted(() => ({
  findTrade: vi.fn(),
  transaction: vi.fn(),
  creditAvailable: vi.fn(),
  notify: vi.fn(),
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
  },
}));

vi.mock("../notifications/notification.service.js", () => ({
  notificationService: {
    notify: mocks.notify,
  },
}));

import { tradeExecutorService } from "./trade-executor.service.js";

function makeTx() {
  return {
    update: () => ({
      set: () => ({
        where: () => ({}),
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
    mocks.notify.mockReset();
    mocks.transaction.mockImplementation(
      async (handler: (tx: ReturnType<typeof makeTx>) => Promise<unknown>) =>
        handler(makeTx()),
    );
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
  });

  it("returns the trade unchanged when already completed (idempotent)", async () => {
    const completed = { ...baseTrade, status: "completed" as const };
    mocks.findTrade.mockResolvedValue(completed);

    const result = await tradeExecutorService.markTradeCompleted(42);

    expect(result).toBe(completed);
    expect(mocks.creditAvailable).not.toHaveBeenCalled();
    expect(mocks.notify).not.toHaveBeenCalled();
  });

  it("completes an offer_sent trade and credits the seller once", async () => {
    mocks.findTrade.mockResolvedValue(baseTrade);
    mocks.creditAvailable.mockResolvedValue(undefined);
    mocks.notify.mockResolvedValue(undefined);

    const result = await tradeExecutorService.markTradeCompleted(42);

    expect(result).toBe(baseTrade);
    expect(mocks.creditAvailable).toHaveBeenCalledTimes(1);
    expect(mocks.creditAvailable).toHaveBeenCalledWith(
      expect.objectContaining({
        userId: 9,
        amount: 10.8,
        referenceId: "trade-sale-42",
      }),
    );
    expect(mocks.notify).toHaveBeenCalledTimes(1);
  });

  it("returns null for a missing trade", async () => {
    mocks.findTrade.mockResolvedValue(undefined);

    expect(await tradeExecutorService.markTradeCompleted(999)).toBeNull();
  });
});
