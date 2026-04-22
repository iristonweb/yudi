import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import express from "express";
import type { AddressInfo } from "node:net";

const mocks = vi.hoisted(() => {
  const findManyMock = vi.fn();
  const findFirstMock = vi.fn();
  const countWhereMock = vi.fn();
  const selectMock = vi.fn(() => ({
    from: () => ({
      where: countWhereMock,
    }),
  }));
  return {
    findManyMock,
    findFirstMock,
    countWhereMock,
    selectMock,
  };
});

vi.mock("@workspace/db", () => ({
  db: {
    query: {
      itemsTable: {
        findMany: mocks.findManyMock,
        findFirst: mocks.findFirstMock,
      },
    },
    select: mocks.selectMock,
  },
}));

vi.mock("../../modules/pricing/transparent-calculator.service.js", () => ({
  pricingService: {
    preview: ({ marketBasePrice }: { marketBasePrice: number }) => ({
      finalPrice: marketBasePrice,
    }),
  },
}));

import router from "./items.js";

const baseRow = {
  id: 1,
  ownerId: 1,
  assetId: "asset-1",
  steamItemId: "class-1",
  marketHashName: "AK-47 | Slate",
  iconUrl: null,
  inspectUrl: null,
  condition: null,
  float: null,
  rarity: null,
  isStatTrak: false,
  isSouvenir: false,
  status: "available" as const,
  listedPrice: "11.00",
  marketBasePrice: "11.00",
  createdAt: new Date(),
  updatedAt: new Date(),
};

async function request(pathname: string): Promise<{ status: number; body: unknown }> {
  const app = express();
  app.use("/api/v1/items", router);
  app.use((err: unknown, _req: express.Request, res: express.Response, _next: express.NextFunction) => {
    res.status(500).json({ message: err instanceof Error ? err.message : String(err) });
  });

  const server = await new Promise<import("node:http").Server>((resolve) => {
    const s = app.listen(0, () => resolve(s));
  });

  try {
    const port = (server.address() as AddressInfo).port;
    const response = await fetch(`http://127.0.0.1:${port}${pathname}`);
    return {
      status: response.status,
      body: await response.json(),
    };
  } finally {
    await new Promise<void>((resolve, reject) => {
      server.close((err) => (err ? reject(err) : resolve()));
    });
  }
}

describe("GET /v1/items", () => {
  beforeEach(() => {
    mocks.findManyMock.mockReset();
    mocks.findFirstMock.mockReset();
    mocks.selectMock.mockReset();
    mocks.countWhereMock.mockReset();
    mocks.selectMock.mockImplementation(() => ({
      from: () => ({ where: mocks.countWhereMock }),
    }));
  });

  afterEach(() => {
    vi.clearAllMocks();
  });

  it("filters knife category from mapped results", async () => {
    mocks.findManyMock.mockResolvedValue([
      { ...baseRow, marketHashName: "★ Karambit | Fade", marketBasePrice: "100.00" },
      { ...baseRow, id: 2, marketHashName: "AK-47 | Slate", marketBasePrice: "10.00" },
    ]);

    const response = await request("/api/v1/items?category=Knife");
    expect(response.status).toBe(200);
    expect(response.body).toMatchObject({
      total: 1,
      items: [{ marketHashName: "★ Karambit | Fade", weaponCategory: "Knife" }],
    });
  });

  it("applies SQL pagination for name_asc without category", async () => {
    mocks.findManyMock.mockResolvedValue([
      { ...baseRow, marketHashName: "AWP | Asiimov" },
    ]);
    mocks.countWhereMock.mockResolvedValue([{ count: 42 }]);

    const response = await request(
      "/api/v1/items?sort=name_asc&limit=1&offset=5",
    );

    expect(response.status).toBe(200);
    expect(response.body).toMatchObject({
      total: 42,
      items: [{ marketHashName: "AWP | Asiimov" }],
    });
    expect(mocks.selectMock).toHaveBeenCalledTimes(1);
    expect(mocks.findManyMock).toHaveBeenCalledTimes(1);
  });
});
