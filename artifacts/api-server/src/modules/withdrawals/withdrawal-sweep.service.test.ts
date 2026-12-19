import { beforeEach, describe, expect, it, vi } from "vitest";

const mocks = vi.hoisted(() => ({
  findManyWithdrawals: vi.fn(),
  transaction: vi.fn(),
  notify: vi.fn(),
}));

vi.mock("@workspace/db", () => ({
  db: {
    query: {
      withdrawRequestsTable: {
        findMany: mocks.findManyWithdrawals,
      },
    },
    transaction: mocks.transaction,
  },
}));

vi.mock("../notifications/notification.service.js", () => ({
  notificationService: {
    notify: mocks.notify,
  },
}));

import { withdrawalSweepService } from "./withdrawal-sweep.service.js";

interface TxOptions {
  withdrawalUpdateReturning?: Array<{ id: number }>;
}

function makeTx(options: TxOptions = {}) {
  return {
    update: () => ({
      set: () => ({
        where: () => ({
          returning: () => options.withdrawalUpdateReturning ?? [{ id: 5 }],
        }),
      }),
    }),
  };
}

const overdueWithdrawal = {
  id: 5,
  userId: 7,
  itemId: 100,
  tradeId: null,
  status: "queued" as const,
  tradeUrl: "https://steamcommunity.com/tradeoffer/new/?partner=1&token=x",
  steamTradeOfferId: null,
  slaDeadlineAt: new Date(Date.now() - 120_000),
  slaBreached: false,
  compensationAmount: null,
  compensationPaidAt: null,
  failureReason: null,
  createdAt: new Date(Date.now() - 3_600_000),
  updatedAt: new Date(Date.now() - 3_000_000),
};

describe("WithdrawalSweepService.sweepOverdueWithdrawals", () => {
  beforeEach(() => {
    mocks.findManyWithdrawals.mockReset();
    mocks.transaction.mockReset();
    mocks.notify.mockReset();
    mocks.transaction.mockImplementation(
      async (handler: (tx: ReturnType<typeof makeTx>) => Promise<unknown>) =>
        handler(makeTx()),
    );
    mocks.notify.mockResolvedValue(undefined);
  });

  it("breaches an overdue queued withdrawal and returns the item", async () => {
    mocks.findManyWithdrawals.mockResolvedValue([overdueWithdrawal]);

    const swept = await withdrawalSweepService.sweepOverdueWithdrawals(50);

    expect(swept).toBe(1);
    expect(mocks.notify).toHaveBeenCalledWith(
      expect.objectContaining({
        userId: 7,
        title: "Withdrawal expired",
      }),
    );
  });

  it("skips a withdrawal a concurrent executor already picked up", async () => {
    mocks.findManyWithdrawals.mockResolvedValue([overdueWithdrawal]);
    mocks.transaction.mockImplementation(
      async (handler: (tx: ReturnType<typeof makeTx>) => Promise<unknown>) =>
        handler(makeTx({ withdrawalUpdateReturning: [] })),
    );

    const swept = await withdrawalSweepService.sweepOverdueWithdrawals(50);

    expect(swept).toBe(0);
    expect(mocks.notify).not.toHaveBeenCalled();
  });

  it("survives a transaction failure without throwing", async () => {
    mocks.findManyWithdrawals.mockResolvedValue([overdueWithdrawal]);
    mocks.transaction.mockRejectedValue(new Error("db down"));

    const swept = await withdrawalSweepService.sweepOverdueWithdrawals(50);

    expect(swept).toBe(0);
    expect(mocks.notify).not.toHaveBeenCalled();
  });
});
