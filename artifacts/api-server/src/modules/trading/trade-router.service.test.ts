import { beforeEach, describe, expect, it, vi } from "vitest";
import { AppError } from "../../core/errors.js";

const mocks = vi.hoisted(() => ({
  findTradeByIdempotency: vi.fn(),
  findItemById: vi.fn(),
  transaction: vi.fn(),
  pricingCalculate: vi.fn(),
  placeTradeHold: vi.fn(),
  refundTradeFunds: vi.fn(),
  debitAvailable: vi.fn(),
  evaluateTrade: vi.fn(),
  enqueueTradeExecution: vi.fn(),
  notify: vi.fn(),
  getPlatformUserId: vi.fn(),
}));

vi.mock("@workspace/db", () => ({
  db: {
    query: {
      tradesTable: {
        findFirst: mocks.findTradeByIdempotency,
      },
      itemsTable: {
        findFirst: mocks.findItemById,
      },
    },
    transaction: mocks.transaction,
  },
}));

vi.mock("../pricing/transparent-calculator.service.js", () => ({
  pricingService: {
    calculate: mocks.pricingCalculate,
  },
}));

vi.mock("../wallet/wallet.service.js", () => ({
  walletService: {
    placeTradeHold: mocks.placeTradeHold,
    refundTradeFunds: mocks.refundTradeFunds,
    debitAvailable: mocks.debitAvailable,
  },
}));

vi.mock("../wallet/platform-account.service.js", () => ({
  platformAccountService: {
    getPlatformUserId: mocks.getPlatformUserId,
  },
}));

vi.mock("../risk/risk-engine.service.js", () => ({
  riskEngineService: {
    evaluateTrade: mocks.evaluateTrade,
  },
}));

vi.mock("./trade-executor.service.js", () => ({
  tradeExecutorService: {
    enqueueTradeExecution: mocks.enqueueTradeExecution,
  },
}));

vi.mock("../notifications/notification.service.js", () => ({
  notificationService: {
    notify: mocks.notify,
  },
}));

import { tradeRouterService } from "./trade-router.service.js";

describe("TradeRouterService", () => {
  beforeEach(() => {
    mocks.findTradeByIdempotency.mockReset();
    mocks.findItemById.mockReset();
    mocks.transaction.mockReset();
    mocks.pricingCalculate.mockReset();
    mocks.placeTradeHold.mockReset().mockResolvedValue(undefined);
    mocks.refundTradeFunds.mockReset().mockResolvedValue(undefined);
    mocks.debitAvailable.mockReset();
    mocks.evaluateTrade.mockReset().mockResolvedValue({ allowed: true });
    mocks.enqueueTradeExecution.mockReset().mockResolvedValue(undefined);
    mocks.notify.mockReset().mockResolvedValue(undefined);
    // The platform SYSTEM account (user id 1) owns the BOT liquidity pool.
    mocks.getPlatformUserId.mockReset().mockResolvedValue(1);
  });

  it("rejects buying own item", async () => {
    mocks.findTradeByIdempotency.mockResolvedValue(null);
    mocks.findItemById.mockResolvedValue({
      id: 10,
      ownerId: 7,
      status: "available",
      marketHashName: "AK-47 | Slate",
      marketBasePrice: "10.00",
    });

    await expect(
      tradeRouterService.createTrade({
        buyerId: 7,
        itemId: 10,
        tradeType: "bot",
        idempotencyKey: "idem-00000001",
      }),
    ).rejects.toMatchObject({
      code: "CANNOT_BUY_OWN_ITEM",
      statusCode: 409,
    });
  });

  it("rejects a BOT purchase of a user-owned item (dedicated lanes)", async () => {
    mocks.findTradeByIdempotency.mockResolvedValue(null);
    mocks.findItemById.mockResolvedValue({
      id: 10,
      ownerId: 8,
      status: "available",
      marketHashName: "AK-47 | Slate",
      marketBasePrice: "10.00",
    });

    await expect(
      tradeRouterService.createTrade({
        buyerId: 7,
        itemId: 10,
        tradeType: "bot",
        idempotencyKey: "idem-00000005",
      }),
    ).rejects.toMatchObject({
      code: "BOT_LANE_REQUIRES_POOL_ITEM",
      statusCode: 409,
    });
    expect(mocks.placeTradeHold).not.toHaveBeenCalled();
  });

  it("rejects a P2P purchase of a platform pool item (dedicated lanes)", async () => {
    mocks.findTradeByIdempotency.mockResolvedValue(null);
    mocks.findItemById.mockResolvedValue({
      id: 10,
      ownerId: 1, // SYSTEM account — BOT liquidity pool
      status: "available",
      marketHashName: "AK-47 | Slate",
      marketBasePrice: "10.00",
    });

    await expect(
      tradeRouterService.createTrade({
        buyerId: 7,
        itemId: 10,
        tradeType: "p2p",
        idempotencyKey: "idem-00000006",
      }),
    ).rejects.toMatchObject({
      code: "P2P_LANE_REQUIRES_USER_ITEM",
      statusCode: 409,
    });
    expect(mocks.placeTradeHold).not.toHaveBeenCalled();
  });

  it("fails when item reservation update returns no row", async () => {
    mocks.findTradeByIdempotency.mockResolvedValue(null);
    mocks.findItemById.mockResolvedValue({
      id: 10,
      ownerId: 1, // platform-owned: passes lane validation, reaches the CAS
      status: "available",
      marketHashName: "AK-47 | Slate",
      marketBasePrice: "10.00",
    });
    mocks.pricingCalculate.mockResolvedValue({
      marketHashName: "AK-47 | Slate",
      tradeType: "bot",
      marketBasePrice: 10,
      liquidityFee: 1,
      liquidityFeePercent: 0.1,
      spread: 1,
      spreadPercent: 0.1,
      finalPrice: 12,
      priceSource: "manual",
      calculatedAt: new Date(),
    });

    mocks.transaction.mockImplementation(async (handler: (tx: any) => Promise<unknown>) => {
      const tx = {
        update: () => ({
          set: () => ({
            where: () => ({
              returning: async () => [],
            }),
          }),
        }),
        insert: () => ({
          values: () => ({
            returning: async () => [],
          }),
        }),
      };
      return handler(tx);
    });

    await expect(
      tradeRouterService.createTrade({
        buyerId: 7,
        itemId: 10,
        tradeType: "bot",
        idempotencyKey: "idem-00000002",
      }),
    ).rejects.toBeInstanceOf(AppError);
  });

  it("places buyer funds on hold (not a silent debit) and enqueues execution", async () => {
    const createdTrade = {
      id: 42,
      buyerId: 7,
      sellerId: 1,
      itemId: 10,
      tradeType: "bot" as const,
      status: "pending" as const,
      basePrice: "10.00",
      liquidityFee: "1.00",
      spread: "1.00",
      totalPrice: "12.00",
      idempotencyKey: "idem-00000003",
      expiresAt: new Date(Date.now() + 60_000),
    };

    mocks.findTradeByIdempotency.mockResolvedValue(null);
    mocks.findItemById.mockResolvedValue({
      id: 10,
      ownerId: 1, // SYSTEM account — BOT liquidity pool item
      status: "available",
      marketHashName: "AK-47 | Slate",
      marketBasePrice: "10.00",
    });
    mocks.pricingCalculate.mockResolvedValue({
      marketHashName: "AK-47 | Slate",
      tradeType: "bot",
      marketBasePrice: 10,
      liquidityFee: 1,
      liquidityFeePercent: 0.1,
      spread: 1,
      spreadPercent: 0.1,
      finalPrice: 12,
      priceSource: "manual",
      calculatedAt: new Date(),
    });
    // The tx mock must be awaitable BOTH as `.where()` (compensation style)
    // and `.returning()` (creation style), like real drizzle builders.
    mocks.transaction.mockImplementation(
      async (handler: (tx: any) => Promise<unknown>) => {
        const tx = {
          update: () => ({
            set: () => ({
              where: () => ({
                returning: async () => [{ id: 10, status: "reserved" }],
              }),
            }),
          }),
          insert: () => ({
            values: () => ({
              returning: async () => [createdTrade],
            }),
          }),
        };
        return handler(tx);
      },
    );

    const trade = await tradeRouterService.createTrade({
      buyerId: 7,
      itemId: 10,
      tradeType: "bot",
      idempotencyKey: "idem-00000003",
    });

    expect(trade).toMatchObject({ id: 42 });
    // Iteration B hold semantics: funds move available → hold, never a
    // silent debit leaving the account at purchase time.
    expect(mocks.placeTradeHold).toHaveBeenCalledWith(
      expect.objectContaining({ userId: 7, amount: 12, tradeId: 42 }),
    );
    expect(mocks.debitAvailable).not.toHaveBeenCalled();
    expect(mocks.enqueueTradeExecution).toHaveBeenCalledWith(42);
  });

  it("compensates and releases the hold when post-commit steps fail", async () => {
    const createdTrade = {
      id: 42,
      buyerId: 7,
      sellerId: 8,
      itemId: 10,
      tradeType: "p2p" as const,
      status: "pending" as const,
      basePrice: "10.00",
      liquidityFee: "1.00",
      spread: "1.00",
      totalPrice: "12.00",
      idempotencyKey: "idem-00000004",
      expiresAt: new Date(Date.now() + 60_000),
    };

    mocks.findTradeByIdempotency
      .mockResolvedValueOnce(null) // idempotency check
      .mockResolvedValueOnce(createdTrade); // compensation read
    mocks.findItemById.mockResolvedValue({
      id: 10,
      ownerId: 8, // user listing — P2P lane
      status: "available",
      marketHashName: "AK-47 | Slate",
      marketBasePrice: "10.00",
    });
    mocks.pricingCalculate.mockResolvedValue({
      marketHashName: "AK-47 | Slate",
      tradeType: "p2p",
      marketBasePrice: 10,
      liquidityFee: 1,
      liquidityFeePercent: 0.1,
      spread: 1,
      spreadPercent: 0.1,
      finalPrice: 12,
      priceSource: "manual",
      calculatedAt: new Date(),
    });
    mocks.transaction.mockImplementation(
      async (handler: (tx: any) => Promise<unknown>) => {
        const tx = {
          update: () => ({
            set: () => ({
              where: () => ({
                returning: async () => [{ id: 10, status: "reserved" }],
                then: (resolve: (value: unknown) => void) => resolve(undefined),
              }),
            }),
          }),
          insert: () => ({
            values: () => ({
              returning: async () => [createdTrade],
              then: (resolve: (value: unknown) => void) => resolve(undefined),
            }),
          }),
        };
        return handler(tx);
      },
    );
    // The hold placement succeeds, but the execution enqueue fails — the
    // compensation must release the reserved item AND refund the held funds.
    mocks.enqueueTradeExecution.mockRejectedValue(new Error("queue down"));

    await expect(
      tradeRouterService.createTrade({
        buyerId: 7,
        itemId: 10,
        tradeType: "p2p",
        idempotencyKey: "idem-00000004",
      }),
    ).rejects.toThrow("queue down");

    expect(mocks.placeTradeHold).toHaveBeenCalledWith(
      expect.objectContaining({ userId: 7, amount: 12, tradeId: 42 }),
    );
    expect(mocks.refundTradeFunds).toHaveBeenCalledWith(
      expect.objectContaining({
        userId: 7,
        amount: 12,
        tradeId: 42,
        referenceId: "trade-refund-42",
      }),
    );
  });
});
