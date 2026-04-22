import { beforeEach, describe, expect, it, vi } from "vitest";
import { AppError } from "../../core/errors.js";

const mocks = vi.hoisted(() => ({
  findTradeByIdempotency: vi.fn(),
  findItemById: vi.fn(),
  transaction: vi.fn(),
  pricingCalculate: vi.fn(),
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

import { tradeRouterService } from "./trade-router.service.js";

describe("TradeRouterService", () => {
  beforeEach(() => {
    mocks.findTradeByIdempotency.mockReset();
    mocks.findItemById.mockReset();
    mocks.transaction.mockReset();
    mocks.pricingCalculate.mockReset();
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

  it("fails when item reservation update returns no row", async () => {
    mocks.findTradeByIdempotency.mockResolvedValue(null);
    mocks.findItemById.mockResolvedValue({
      id: 10,
      ownerId: 8,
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
});
