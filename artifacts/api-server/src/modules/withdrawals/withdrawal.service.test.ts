import { beforeEach, describe, expect, it, vi } from "vitest";
import { AppError } from "../../core/errors.js";

const mocks = vi.hoisted(() => ({
  findItemById: vi.fn(),
  transaction: vi.fn(),
}));

vi.mock("@workspace/db", () => ({
  db: {
    query: {
      itemsTable: {
        findFirst: mocks.findItemById,
      },
    },
    transaction: mocks.transaction,
  },
}));

import { withdrawalService } from "./withdrawal.service.js";

describe("WithdrawalService", () => {
  beforeEach(() => {
    mocks.findItemById.mockReset();
    mocks.transaction.mockReset();
  });

  it("fails when conditional reservation cannot lock the item", async () => {
    mocks.findItemById.mockResolvedValue({
      id: 15,
      ownerId: 5,
      status: "available",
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
      withdrawalService.createWithdrawal({
        userId: 5,
        itemId: 15,
        tradeUrl: "https://steamcommunity.com/tradeoffer/new/?partner=1&token=abc",
      }),
    ).rejects.toBeInstanceOf(AppError);
  });
});
