import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const mocks = vi.hoisted(() => ({
  findMany: vi.fn(),
  transaction: vi.fn(),
  loggerInfo: vi.fn(),
  loggerWarn: vi.fn(),
  loggerError: vi.fn(),
}));

vi.mock("@workspace/db", () => ({
  db: {
    query: {
      itemsTable: {
        findMany: mocks.findMany,
      },
    },
    transaction: mocks.transaction,
  },
}));

vi.mock("../../lib/logger.js", () => ({
  logger: {
    info: mocks.loggerInfo,
    warn: mocks.loggerWarn,
    error: mocks.loggerError,
  },
}));

import { steamInventorySyncService } from "./steam-inventory-sync.service.js";

describe("SteamInventorySyncService.syncUserInventory", () => {
  const originalFetch = globalThis.fetch;
  const updateSets: Array<Record<string, unknown>> = [];
  const insertValues: Array<Record<string, unknown>> = [];

  beforeEach(() => {
    updateSets.length = 0;
    insertValues.length = 0;
    mocks.findMany.mockReset();
    mocks.transaction.mockReset();
    mocks.loggerInfo.mockReset();
    mocks.loggerWarn.mockReset();
    mocks.loggerError.mockReset();

    mocks.transaction.mockImplementation(async (handler: (tx: any) => Promise<unknown>) => {
      const tx = {
        update: () => ({
          set: (payload: Record<string, unknown>) => ({
            where: async () => {
              updateSets.push(payload);
              return [];
            },
          }),
        }),
        insert: () => ({
          values: async (payload: Record<string, unknown>) => {
            insertValues.push(payload);
            return [];
          },
        }),
      };
      return handler(tx);
    });
  });

  afterEach(() => {
    globalThis.fetch = originalFetch;
  });

  it("withdraws stale available items on trusted sync", async () => {
    mocks.findMany.mockResolvedValue([
      {
        ownerId: 42,
        assetId: "asset-1",
        status: "withdrawn",
      },
      {
        ownerId: 42,
        assetId: "asset-2",
        status: "available",
      },
    ]);

    globalThis.fetch = vi.fn(
      async () =>
        ({
          status: 200,
          json: async () => ({
            success: 1,
            total_inventory_count: 1,
            assets: [{ assetid: "asset-1", classid: "c1", instanceid: "i1" }],
            descriptions: [{ classid: "c1", instanceid: "i1", market_hash_name: "AK-47 | Slate" }],
          }),
        }) as unknown as Response,
    ) as unknown as typeof fetch;

    const result = await steamInventorySyncService.syncUserInventory({
      steamId: "steam-trusted",
      userId: 42,
      refresh: "true",
    });

    expect(result.totalCount).toBe(1);
    expect(insertValues).toHaveLength(0);
    expect(updateSets.some((payload) => payload.status === "available")).toBe(true);
    expect(updateSets.some((payload) => payload.status === "withdrawn")).toBe(true);
  });

  it("skips withdrawn transition on suspicious sync payload", async () => {
    mocks.findMany.mockResolvedValue([
      {
        ownerId: 99,
        assetId: "asset-legacy",
        status: "available",
      },
    ]);

    globalThis.fetch = vi.fn(
      async () =>
        ({
          status: 200,
          json: async () => ({
            success: 1,
            total_inventory_count: 2,
            assets: [{ assetid: "asset-a", classid: "c-a", instanceid: "i-a" }],
            descriptions: [],
          }),
        }) as unknown as Response,
    ) as unknown as typeof fetch;

    const result = await steamInventorySyncService.syncUserInventory({
      steamId: "steam-suspicious",
      userId: 99,
      refresh: "1",
    });

    expect(result.totalCount).toBe(0);
    expect(updateSets.some((payload) => payload.status === "withdrawn")).toBe(false);
    expect(mocks.loggerWarn).toHaveBeenCalledTimes(1);
  });

  it("allows withdrawn transition for truly empty inventory", async () => {
    mocks.findMany.mockResolvedValue([
      {
        ownerId: 101,
        assetId: "asset-legacy",
        status: "available",
      },
    ]);

    globalThis.fetch = vi.fn(
      async () =>
        ({
          status: 200,
          json: async () => ({
            success: 1,
            total_inventory_count: 0,
            assets: [],
            descriptions: [],
          }),
        }) as unknown as Response,
    ) as unknown as typeof fetch;

    const result = await steamInventorySyncService.syncUserInventory({
      steamId: "steam-empty",
      userId: 101,
      refresh: "yes",
    });

    expect(result.totalCount).toBe(0);
    expect(updateSets.some((payload) => payload.status === "withdrawn")).toBe(true);
    expect(mocks.loggerWarn).not.toHaveBeenCalled();
  });
});
