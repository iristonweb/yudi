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

/** Legacy `/profiles/{id}/inventory/json/730/2/` payload, as Steam serves it. */
const legacyPayload = {
  success: true,
  total_inventory_count: 2,
  rgInventory: {
    "111": { id: "111", classid: "c1", instanceid: "i1", amount: "1", pos: 1 },
    "222": { id: "222", classid: "c2", instanceid: "i2", amount: "1", pos: 2 },
  },
  rgDescriptions: {
    c1_i1: {
      classid: "c1",
      instanceid: "i1",
      market_hash_name: "AK-47 | Slate (Field-Tested)",
      icon_url: "icon-ak",
      tags: [{ category: "Rarity", name: "Classified" }],
    },
    c2_i2: {
      classid: "c2",
      instanceid: "i2",
      market_hash_name: "StatTrak™ AWP | Asiimov (Field-Tested)",
      icon_url: "icon-awp",
    },
  },
  rgCurrency: [],
};

describe("SteamInventorySyncService.syncUserInventory", () => {
  const originalFetch = globalThis.fetch;
  const updateSets: Array<Record<string, unknown>> = [];
  const insertValues: Array<Record<string, unknown>> = [];
  const fetchUrls: string[] = [];

  beforeEach(() => {
    updateSets.length = 0;
    insertValues.length = 0;
    fetchUrls.length = 0;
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
          values: (payload: Record<string, unknown>) => ({
            // Mirror drizzle's insert().values().returning() chain: the
            // service reads the generated id back after inserting.
            returning: async () => {
              insertValues.push(payload);
              return [{ id: insertValues.length }];
            },
          }),
        }),
      };
      return handler(tx);
    });
  });

  afterEach(() => {
    globalThis.fetch = originalFetch;
  });

  /** fetch mock that records every requested URL, like undici does. */
  function mockFetchOnce(handler: (url: string, call: number) => unknown): void {
    let call = 0;
    globalThis.fetch = vi.fn(async (input: unknown) => {
      call += 1;
      const url = String((input as { toString(): string }).toString());
      fetchUrls.push(url);
      return handler(url, call);
    }) as unknown as typeof fetch;
  }

  it("uses the legacy profile endpoint first and normalizes rgInventory/rgDescriptions", async () => {
    mocks.findMany.mockResolvedValue([]);

    mockFetchOnce(() => ({
      status: 200,
      json: async () => structuredClone(legacyPayload),
    }));

    const result = await steamInventorySyncService.syncUserInventory({
      steamId: "steam-legacy-ok",
      userId: 55,
      refresh: "true",
    });

    expect(fetchUrls).toHaveLength(1);
    expect(fetchUrls[0]).toContain("/profiles/steam-legacy-ok/inventory/json/730/2");
    expect(result.totalCount).toBe(2);
    expect(result.diagnostics?.endpoint).toBe("legacy");

    const ak = result.items.find((i) => i.marketHashName.includes("AK-47"));
    expect(ak).toMatchObject({
      assetId: "111",
      steamItemId: "c1",
      condition: "field_tested",
      rarity: "Classified",
      isStatTrak: false,
    });
    const awp = result.items.find((i) => i.marketHashName.includes("AWP"));
    expect(awp).toMatchObject({ assetId: "222", isStatTrak: true });
    expect(awp?.iconUrl).toContain("community.cloudflare.steamstatic.com");

    expect(insertValues).toHaveLength(2);
    expect(insertValues[0]).toMatchObject({
      ownerId: 55,
      assetId: "111",
      status: "available",
    });
  });

  it("throws STEAM_INVENTORY_PRIVATE when Steam reports a private profile", async () => {
    mockFetchOnce(() => ({
      status: 200,
      json: async () => ({ success: false, Error: "This profile is private." }),
    }));

    await expect(
      steamInventorySyncService.syncUserInventory({
        steamId: "steam-private",
        userId: 77,
        refresh: "true",
      }),
    ).rejects.toMatchObject({ code: "STEAM_INVENTORY_PRIVATE" });

    expect(fetchUrls).toHaveLength(1);
    expect(mocks.transaction).not.toHaveBeenCalled();
    expect(mocks.findMany).not.toHaveBeenCalled();
  });

  it("throws STEAM_INVENTORY_PRIVATE when both endpoints are denied (401/403)", async () => {
    mockFetchOnce(() => ({ status: 403, headers: { get: () => null } }));

    await expect(
      steamInventorySyncService.syncUserInventory({
        steamId: "steam-both-denied",
        userId: 78,
        refresh: "true",
      }),
    ).rejects.toMatchObject({ code: "STEAM_INVENTORY_PRIVATE" });

    // one legacy attempt + one paginated attempt, both refused
    expect(fetchUrls).toHaveLength(2);
    expect(mocks.transaction).not.toHaveBeenCalled();
  });

  it("retries a rate-limited legacy request once and succeeds", async () => {
    mocks.findMany.mockResolvedValue([]);

    mockFetchOnce((_url, call) =>
      call === 1
        ? { status: 429, headers: { get: () => "0" } }
        : { status: 200, json: async () => structuredClone(legacyPayload) },
    );

    const result = await steamInventorySyncService.syncUserInventory({
      steamId: "steam-429-then-ok",
      userId: 79,
      refresh: "true",
    });

    expect(result.diagnostics?.endpoint).toBe("legacy");
    expect(result.totalCount).toBe(2);
    // both calls hit the legacy endpoint (retry, not fallback)
    expect(fetchUrls).toHaveLength(2);
    expect(fetchUrls.every((u) => u.includes("/profiles/"))).toBe(true);
  });

  it("throws STEAM_INVENTORY_RATE_LIMITED when Steam keeps answering 429", async () => {
    // no previously synced items in the DB -> nothing stale to serve
    mocks.findMany.mockResolvedValue([]);

    mockFetchOnce(() => ({ status: 429, headers: { get: () => "0" } }));

    await expect(
      steamInventorySyncService.syncUserInventory({
        steamId: "steam-429-forever",
        userId: 80,
        refresh: "true",
      }),
    ).rejects.toMatchObject({ code: "STEAM_INVENTORY_RATE_LIMITED" });

    // legacy: 2 attempts (retry), paginated: 2 attempts (retry)
    expect(fetchUrls).toHaveLength(4);
    expect(mocks.transaction).not.toHaveBeenCalled();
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

  it("serves the last successful sync from the DB when Steam keeps answering 429", async () => {
    const syncedAt = new Date("2026-12-21T09:00:00Z");
    mocks.findMany.mockResolvedValue([
      {
        ownerId: 120,
        assetId: "db-1",
        steamItemId: "c-db1",
        marketHashName: "AK-47 | Slate (Field-Tested)",
        iconUrl: null,
        inspectUrl: null,
        condition: "field_tested",
        rarity: "Classified",
        isStatTrak: false,
        isSouvenir: false,
        status: "available",
        updatedAt: syncedAt,
      },
      {
        ownerId: 120,
        assetId: "db-2",
        steamItemId: "c-db2",
        marketHashName: "AWP | Asiimov (Field-Tested)",
        iconUrl: null,
        inspectUrl: null,
        condition: "field_tested",
        rarity: "Covert",
        isStatTrak: true,
        isSouvenir: false,
        status: "withdrawn",
        updatedAt: new Date("2026-12-21T08:00:00Z"),
      },
    ]);

    mockFetchOnce(() => ({ status: 429, headers: { get: () => "0" } }));

    const result = await steamInventorySyncService.syncUserInventory({
      steamId: "steam-429-stale-db",
      userId: 120,
      refresh: "true",
    });

    expect(result.cached).toBe(true);
    expect(result.cachedAt).toBe(syncedAt.toISOString());
    // the withdrawn DB row is filtered out, matching live-sync semantics
    expect(result.totalCount).toBe(1);
    expect(result.items[0]).toMatchObject({
      assetId: "db-1",
      marketHashName: "AK-47 | Slate (Field-Tested)",
      condition: "field_tested",
    });
    expect(result.syncWarning).toMatch(/last successful sync/i);
    expect(mocks.transaction).not.toHaveBeenCalled();
    // legacy 2 attempts + paginated 2 attempts, all rate limited
    expect(fetchUrls).toHaveLength(4);
  });

  it("does not retry within a long Retry-After window", async () => {
    mocks.findMany.mockResolvedValue([]);

    mockFetchOnce(() => ({ status: 429, headers: { get: () => "60" } }));

    await expect(
      steamInventorySyncService.syncUserInventory({
        steamId: "steam-429-long-retry-after",
        userId: 121,
        refresh: "true",
      }),
    ).rejects.toMatchObject({ code: "STEAM_INVENTORY_RATE_LIMITED" });

    // one attempt per endpoint: Steam asked to wait 60s, so a same-window
    // retry would only burn the second attempt into the same 429
    expect(fetchUrls).toHaveLength(2);
  });

  it("still throws STEAM_INVENTORY_PRIVATE when the DB already has synced items", async () => {
    mocks.findMany.mockResolvedValue([
      {
        ownerId: 122,
        assetId: "db-1",
        status: "available",
        updatedAt: new Date(),
      },
    ]);

    mockFetchOnce(() => ({
      status: 200,
      json: async () => ({ success: false, Error: "This profile is private." }),
    }));

    await expect(
      steamInventorySyncService.syncUserInventory({
        steamId: "steam-private-with-db",
        userId: 122,
        refresh: "true",
      }),
    ).rejects.toMatchObject({ code: "STEAM_INVENTORY_PRIVATE" });

    expect(mocks.findMany).not.toHaveBeenCalled();
    expect(mocks.transaction).not.toHaveBeenCalled();
  });

  it("serves the cached inventory without contacting Steam when refresh is throttled", async () => {
    mocks.findMany.mockResolvedValue([]);

    mockFetchOnce(() => ({
      status: 200,
      json: async () => structuredClone(legacyPayload),
    }));

    const first = await steamInventorySyncService.syncUserInventory({
      steamId: "steam-throttled",
      userId: 123,
      refresh: "true",
    });
    expect(first.cached).toBe(false);
    expect(fetchUrls).toHaveLength(1);

    // an immediate second live sync must not hit Steam again
    const second = await steamInventorySyncService.syncUserInventory({
      steamId: "steam-throttled",
      userId: 123,
      refresh: "true",
    });

    expect(second.cached).toBe(true);
    expect(second.totalCount).toBe(2);
    expect(second.syncWarning).toMatch(/throttled/i);
    expect(fetchUrls).toHaveLength(1);
  });
});
