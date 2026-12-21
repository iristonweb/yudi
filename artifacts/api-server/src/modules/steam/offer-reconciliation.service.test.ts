import { beforeEach, describe, expect, it, vi } from "vitest";

const mocks = vi.hoisted(() => ({
  findTrade: vi.fn(),
  findManyTrades: vi.fn(),
  findWithdrawal: vi.fn(),
  findManyWithdrawals: vi.fn(),
  transaction: vi.fn(),
  updateReturning: [] as Array<{ id: number }>,
  refundTradeFunds: vi.fn(),
  notify: vi.fn(),
  markTradeCompleted: vi.fn(),
  getOffer: vi.fn(),
  clientAvailable: true,
}));

vi.mock("@workspace/db", () => ({
  db: {
    query: {
      tradesTable: {
        findFirst: mocks.findTrade,
        findMany: mocks.findManyTrades,
      },
      withdrawRequestsTable: {
        findFirst: mocks.findWithdrawal,
        findMany: mocks.findManyWithdrawals,
      },
    },
    transaction: mocks.transaction,
    update: vi.fn(() => ({
      set: () => ({
        where: () => ({
          returning: () => mocks.updateReturning,
        }),
      }),
    })),
    insert: vi.fn(() => ({ values: () => Promise.resolve({}) })),
  },
}));

vi.mock("../wallet/wallet.service.js", () => ({
  walletService: { refundTradeFunds: mocks.refundTradeFunds },
}));

vi.mock("../notifications/notification.service.js", () => ({
  notificationService: { notify: mocks.notify },
}));

vi.mock("../trading/trade-executor.service.js", () => ({
  tradeExecutorService: { markTradeCompleted: mocks.markTradeCompleted },
}));

vi.mock("./steam-offer-client.js", () => ({
  getSteamOfferClient: () =>
    mocks.clientAvailable ? { getTradeOffer: mocks.getOffer } : null,
  isSimulatedOfferId: (id: string) =>
    id.startsWith("SIM-") || id.startsWith("WDR-"),
}));

import { offerReconciliationService } from "./offer-reconciliation.service.js";

interface TxOptions {
  updateReturning?: Array<{ id: number }>;
}

function makeTx(options: TxOptions = {}) {
  return {
    update: () => ({
      set: () => ({
        where: () => ({
          returning: () => options.updateReturning ?? [{ id: 42 }],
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
  steamTradeOfferId: "123456789012345678",
  botSteamId: null,
  idempotencyKey: "idem-key-42",
  expiresAt: new Date(Date.now() - 60_000),
  completedAt: null,
  createdAt: new Date(),
  updatedAt: new Date(),
};

const baseWithdrawal = {
  id: 5,
  userId: 7,
  itemId: 100,
  tradeId: null,
  status: "sent" as const,
  tradeUrl: "https://steamcommunity.com/tradeoffer/new/?partner=1&token=x",
  steamTradeOfferId: "123456789012345678",
  slaDeadlineAt: new Date(Date.now() + 60_000),
  slaBreached: false,
  compensationAmount: null,
  compensationPaidAt: null,
  failureReason: null,
  createdAt: new Date(),
  updatedAt: new Date(),
};

describe("OfferReconciliationService — trades", () => {
  beforeEach(() => {
    mocks.findTrade.mockReset();
    mocks.findManyTrades.mockReset();
    mocks.findWithdrawal.mockReset();
    mocks.findManyWithdrawals.mockReset();
    mocks.transaction.mockReset();
    mocks.updateReturning.length = 0;
    mocks.refundTradeFunds.mockReset().mockResolvedValue(undefined);
    mocks.notify.mockReset().mockResolvedValue(undefined);
    mocks.markTradeCompleted.mockReset().mockResolvedValue(baseTrade);
    mocks.getOffer.mockReset();
    mocks.clientAvailable = true;
    mocks.transaction.mockImplementation(
      async (handler: (tx: ReturnType<typeof makeTx>) => Promise<unknown>) =>
        handler(makeTx()),
    );
  });

  it("settles the trade when Steam reports the offer accepted", async () => {
    mocks.findTrade.mockResolvedValue(baseTrade);
    mocks.getOffer.mockResolvedValue({
      offerId: "123456789012345678",
      stateCode: 3,
      stateName: "accepted",
    });

    const action = await offerReconciliationService.reconcileTradeOffer(42);

    expect(action).toBe("completed");
    expect(mocks.markTradeCompleted).toHaveBeenCalledWith(42);
    expect(mocks.notify).toHaveBeenCalledWith(
      expect.objectContaining({ userId: 7, title: "Trade completed" }),
    );
    expect(mocks.refundTradeFunds).not.toHaveBeenCalled();
  });

  it("fails the trade and refunds the buyer on a declined offer", async () => {
    mocks.findTrade.mockResolvedValue(baseTrade);
    mocks.getOffer.mockResolvedValue({
      offerId: "123456789012345678",
      stateCode: 7,
      stateName: "declined",
    });

    const action = await offerReconciliationService.reconcileTradeOffer(42);

    expect(action).toBe("failed");
    expect(mocks.markTradeCompleted).not.toHaveBeenCalled();
    expect(mocks.refundTradeFunds).toHaveBeenCalledWith(
      expect.objectContaining({
        userId: 7,
        amount: 10.8,
        tradeId: 42,
        referenceId: "trade-steam-fail-refund-42",
      }),
    );
    expect(mocks.notify).toHaveBeenCalledWith(
      expect.objectContaining({ userId: 7, title: "Trade failed" }),
    );
  });

  it("does not refund twice when a concurrent path already resolved the trade", async () => {
    mocks.findTrade.mockResolvedValue(baseTrade);
    mocks.getOffer.mockResolvedValue({
      offerId: "123456789012345678",
      stateCode: 6,
      stateName: "canceled",
    });
    // The compare-and-set update loses (status already flipped elsewhere).
    mocks.transaction.mockImplementation(
      async (handler: (tx: ReturnType<typeof makeTx>) => Promise<unknown>) =>
        handler(makeTx({ updateReturning: [] })),
    );

    const action = await offerReconciliationService.reconcileTradeOffer(42);

    expect(action).toBe("failed");
    expect(mocks.refundTradeFunds).not.toHaveBeenCalled();
    expect(mocks.notify).not.toHaveBeenCalled();
  });

  it("extends the SLA when the offer is in Steam escrow", async () => {
    mocks.findTrade.mockResolvedValue(baseTrade);
    mocks.getOffer.mockResolvedValue({
      offerId: "123456789012345678",
      stateCode: 10,
      stateName: "in_escrow",
    });

    const action = await offerReconciliationService.reconcileTradeOffer(42);

    expect(action).toBe("escrow_extended");
    expect(mocks.markTradeCompleted).not.toHaveBeenCalled();
    expect(mocks.refundTradeFunds).not.toHaveBeenCalled();
    expect(mocks.notify).toHaveBeenCalledWith(
      expect.objectContaining({ userId: 7, title: "Trade in escrow" }),
    );
  });

  it("waits on active offers and does nothing on unknown state", async () => {
    mocks.findTrade.mockResolvedValue(baseTrade);
    mocks.getOffer
      .mockResolvedValueOnce({
        offerId: "123456789012345678",
        stateCode: 2,
        stateName: "active",
      })
      .mockResolvedValueOnce({
        offerId: "123456789012345678",
        stateCode: null,
        stateName: null,
      });

    expect(await offerReconciliationService.reconcileTradeOffer(42)).toBe(
      "waiting",
    );
    expect(await offerReconciliationService.reconcileTradeOffer(42)).toBe(
      "unknown",
    );
    expect(mocks.markTradeCompleted).not.toHaveBeenCalled();
    expect(mocks.refundTradeFunds).not.toHaveBeenCalled();
  });

  it("skips simulated offers and throws when verification is not configured", async () => {
    mocks.findTrade.mockResolvedValue({
      ...baseTrade,
      steamTradeOfferId: "SIM-42-1700000000",
    });
    expect(await offerReconciliationService.reconcileTradeOffer(42)).toBe(
      "skipped",
    );
    expect(mocks.getOffer).not.toHaveBeenCalled();

    mocks.clientAvailable = false;
    mocks.findTrade.mockResolvedValue(baseTrade);
    await expect(
      offerReconciliationService.reconcileTradeOffer(42),
    ).rejects.toMatchObject({
      code: "STEAM_OFFERS_NOT_CONFIGURED",
      statusCode: 503,
    });
  });

  it("reconciles only real offers in the due pass (and throttles repeats)", async () => {
    const realTrade = { ...baseTrade, id: 43 };
    mocks.findManyTrades
      .mockResolvedValueOnce([
        { ...baseTrade, id: 50, steamTradeOfferId: "SIM-50-1700000000" },
        realTrade,
      ])
      .mockResolvedValueOnce([realTrade]); // immediate second pass
    mocks.getOffer.mockResolvedValue({
      offerId: "123456789012345678",
      stateCode: 2,
      stateName: "active",
    });

    const first = await offerReconciliationService.reconcileDueTrades(25);
    expect(first).toEqual({
      completed: 0,
      failed: 0,
      escrowExtended: 0,
      waiting: 1,
      unknown: 0,
    });
    expect(mocks.getOffer).toHaveBeenCalledTimes(1);

    // The second immediate pass must be throttled (Steam rate-limit respect).
    const second = await offerReconciliationService.reconcileDueTrades(25);
    expect(second.waiting).toBe(0);
    expect(mocks.getOffer).toHaveBeenCalledTimes(1);
  });

  it("returns zero counts when verification is not configured", async () => {
    mocks.clientAvailable = false;
    const counts = await offerReconciliationService.reconcileDueTrades(25);
    expect(counts).toEqual({
      completed: 0,
      failed: 0,
      escrowExtended: 0,
      waiting: 0,
      unknown: 0,
    });
    expect(mocks.findManyTrades).not.toHaveBeenCalled();
  });
});

describe("OfferReconciliationService — withdrawals", () => {
  beforeEach(() => {
    mocks.findWithdrawal.mockReset();
    mocks.findManyWithdrawals.mockReset();
    mocks.transaction.mockReset();
    mocks.updateReturning.length = 0;
    mocks.refundTradeFunds.mockReset().mockResolvedValue(undefined);
    mocks.notify.mockReset().mockResolvedValue(undefined);
    mocks.getOffer.mockReset();
    mocks.clientAvailable = true;
    mocks.transaction.mockImplementation(
      async (handler: (tx: ReturnType<typeof makeTx>) => Promise<unknown>) =>
        handler(makeTx()),
    );
  });

  it("completes the withdrawal when Steam reports the offer accepted", async () => {
    mocks.findWithdrawal.mockResolvedValue(baseWithdrawal);
    mocks.getOffer.mockResolvedValue({
      offerId: "123456789012345678",
      stateCode: 3,
      stateName: "accepted",
    });
    mocks.updateReturning.push({ id: 5 });

    const action = await offerReconciliationService.reconcileWithdrawalOffer(5);

    expect(action).toBe("completed");
    expect(mocks.notify).toHaveBeenCalledWith(
      expect.objectContaining({ userId: 7, title: "Withdrawal completed" }),
    );
  });

  it("fails the withdrawal and returns the item when the offer was canceled", async () => {
    mocks.findWithdrawal.mockResolvedValue(baseWithdrawal);
    mocks.getOffer.mockResolvedValue({
      offerId: "123456789012345678",
      stateCode: 6,
      stateName: "canceled",
    });

    const action = await offerReconciliationService.reconcileWithdrawalOffer(5);

    expect(action).toBe("failed");
    expect(mocks.notify).toHaveBeenCalledWith(
      expect.objectContaining({ userId: 7, title: "Withdrawal failed" }),
    );
  });

  it("waits on active offers and skips simulated ones", async () => {
    mocks.findWithdrawal.mockResolvedValue(baseWithdrawal);
    mocks.getOffer.mockResolvedValue({
      offerId: "123456789012345678",
      stateCode: 2,
      stateName: "active",
    });
    expect(
      await offerReconciliationService.reconcileWithdrawalOffer(5),
    ).toBe("waiting");

    mocks.findWithdrawal.mockResolvedValue({
      ...baseWithdrawal,
      steamTradeOfferId: "WDR-5-1700000000",
    });
    expect(
      await offerReconciliationService.reconcileWithdrawalOffer(5),
    ).toBe("skipped");
    expect(mocks.getOffer).toHaveBeenCalledTimes(1);
  });
});
