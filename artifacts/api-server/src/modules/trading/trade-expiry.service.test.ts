import { beforeEach, describe, expect, it, vi } from "vitest";
import { inspect } from "node:util";

const mocks = vi.hoisted(() => ({
  findTrade: vi.fn(),
  findManyTrades: vi.fn(),
  findLedgerEntry: vi.fn(),
  transaction: vi.fn(),
  refundTradeFunds: vi.fn(),
  notify: vi.fn(),
}));

vi.mock("@workspace/db", () => ({
  db: {
    query: {
      tradesTable: {
        findFirst: mocks.findTrade,
        findMany: mocks.findManyTrades,
      },
      walletLedgerEntriesTable: {
        findFirst: mocks.findLedgerEntry,
      },
    },
    transaction: mocks.transaction,
  },
}));

vi.mock("../wallet/wallet.service.js", () => ({
  walletService: {
    refundTradeFunds: mocks.refundTradeFunds,
  },
}));

vi.mock("../notifications/notification.service.js", () => ({
  notificationService: {
    notify: mocks.notify,
  },
}));

import { tradeExpiryService } from "./trade-expiry.service.js";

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

const staleTrade = {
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
  expiresAt: new Date(Date.now() - 60_000),
  completedAt: null,
  createdAt: new Date(Date.now() - 3_600_000),
  updatedAt: new Date(Date.now() - 120_000),
};

describe("TradeExpiryService", () => {
  beforeEach(() => {
    mocks.findTrade.mockReset();
    mocks.findManyTrades.mockReset();
    mocks.findLedgerEntry.mockReset();
    mocks.transaction.mockReset();
    mocks.refundTradeFunds.mockReset();
    mocks.notify.mockReset();
    mocks.transaction.mockImplementation(
      async (handler: (tx: ReturnType<typeof makeTx>) => Promise<unknown>) =>
        handler(makeTx()),
    );
    mocks.refundTradeFunds.mockResolvedValue(undefined);
    mocks.notify.mockResolvedValue(undefined);
  });

  describe("sweepExpiredTrades", () => {
    it("expires a stale trade, releases the item and refunds the buyer", async () => {
      mocks.findManyTrades
        .mockResolvedValueOnce([staleTrade]) // stale sweep
        .mockResolvedValueOnce([]); // heal sweep: nothing to retry

      const result = await tradeExpiryService.sweepExpiredTrades(50);

      expect(result).toEqual({ expired: 1, refunded: 1 });
      expect(mocks.refundTradeFunds).toHaveBeenCalledWith(
        expect.objectContaining({
          userId: 7,
          amount: 10.8,
          tradeId: 42,
          referenceId: "trade-expiry-refund-42",
        }),
      );
      expect(mocks.notify).toHaveBeenCalledWith(
        expect.objectContaining({
          userId: 7,
          title: "Trade expired",
        }),
      );
    });

    it("does not refund when a concurrent completion won the status flip", async () => {
      mocks.findManyTrades
        .mockResolvedValueOnce([staleTrade])
        .mockResolvedValueOnce([]);
      mocks.transaction.mockImplementation(
        async (handler: (tx: ReturnType<typeof makeTx>) => Promise<unknown>) =>
          handler(makeTx({ tradeUpdateReturning: [] })),
      );

      const result = await tradeExpiryService.sweepExpiredTrades(50);

      expect(result).toEqual({ expired: 0, refunded: 0 });
      expect(mocks.refundTradeFunds).not.toHaveBeenCalled();
      expect(mocks.notify).not.toHaveBeenCalled();
    });

    it("heals a recently expired trade whose refund entry is missing", async () => {
      mocks.findManyTrades
        .mockResolvedValueOnce([]) // stale sweep: clean
        .mockResolvedValueOnce([staleTrade]); // heal sweep: expired, maybe unrefunded
      mocks.findLedgerEntry.mockResolvedValue(null); // no refund entry

      const result = await tradeExpiryService.sweepExpiredTrades(50);

      expect(result).toEqual({ expired: 0, refunded: 1 });
      expect(mocks.refundTradeFunds).toHaveBeenCalledWith(
        expect.objectContaining({
          referenceId: "trade-expiry-refund-42",
        }),
      );
    });

    it("skips healing when the refund ledger entry already exists", async () => {
      mocks.findManyTrades
        .mockResolvedValueOnce([])
        .mockResolvedValueOnce([staleTrade]);
      mocks.findLedgerEntry.mockResolvedValue({ id: 900 });

      const result = await tradeExpiryService.sweepExpiredTrades(50);

      expect(result).toEqual({ expired: 0, refunded: 0 });
      expect(mocks.refundTradeFunds).not.toHaveBeenCalled();
    });

    it("survives a transaction failure without throwing", async () => {
      mocks.findManyTrades
        .mockResolvedValueOnce([staleTrade])
        .mockResolvedValueOnce([]);
      mocks.transaction.mockRejectedValue(new Error("db down"));

      const result = await tradeExpiryService.sweepExpiredTrades(50);

      expect(result).toEqual({ expired: 0, refunded: 0 });
    });
  });

  describe("sweepStaleTradesForUser", () => {
    it("expires only the requesting user's stale trades", async () => {
      mocks.findManyTrades.mockResolvedValueOnce([staleTrade]);

      const expired = await tradeExpiryService.sweepStaleTradesForUser(7, 20);

      expect(expired).toBe(1);
      // The buyer filter must be part of the query (drizzle SQL objects are
      // circular — inspect instead of JSON.stringify).
      const callArg = mocks.findManyTrades.mock.calls[0][0] as {
        where: unknown;
      };
      expect(inspect(callArg.where, { depth: 8 })).toContain("buyerId");
      expect(mocks.refundTradeFunds).toHaveBeenCalledWith(
        expect.objectContaining({ userId: 7 }),
      );
    });
  });

  describe("expireTradeIfStale", () => {
    it("expires a stale trade by id", async () => {
      mocks.findTrade.mockResolvedValue(staleTrade);

      expect(await tradeExpiryService.expireTradeIfStale(42)).toBe(true);
      expect(mocks.refundTradeFunds).toHaveBeenCalledTimes(1);
    });

    it("ignores a trade whose SLA window has not passed", async () => {
      mocks.findTrade.mockResolvedValue({
        ...staleTrade,
        expiresAt: new Date(Date.now() + 60_000),
      });

      expect(await tradeExpiryService.expireTradeIfStale(42)).toBe(false);
      expect(mocks.refundTradeFunds).not.toHaveBeenCalled();
    });

    it("ignores non-expirable statuses and missing trades", async () => {
      mocks.findTrade.mockResolvedValue({ ...staleTrade, status: "completed" });
      expect(await tradeExpiryService.expireTradeIfStale(42)).toBe(false);

      mocks.findTrade.mockResolvedValue(undefined);
      expect(await tradeExpiryService.expireTradeIfStale(42)).toBe(false);

      expect(mocks.refundTradeFunds).not.toHaveBeenCalled();
    });
  });
});
