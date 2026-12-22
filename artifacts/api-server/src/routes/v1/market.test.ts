import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import express from "express";
import type { AddressInfo } from "node:net";

const mocks = vi.hoisted(() => ({
  selectMock: vi.fn(),
}));

vi.mock("@workspace/db", () => ({
  db: {
    select: mocks.selectMock,
  },
}));

import router from "./market.js";

async function request(
  path: string,
  init?: RequestInit,
): Promise<{ status: number; body: unknown }> {
  const app = express();
  app.use(express.json());
  app.use("/api/v1/market", router);
  app.use(
    (
      err: unknown,
      _req: express.Request,
      res: express.Response,
      _next: express.NextFunction,
    ) => {
      const status =
        typeof err === "object" &&
        err !== null &&
        "statusCode" in err &&
        typeof (err as { statusCode?: unknown }).statusCode === "number"
          ? (err as { statusCode: number }).statusCode
          : 500;
      const message =
        typeof err === "object" &&
        err !== null &&
        "message" in err &&
        typeof (err as { message?: string }).message === "string"
          ? (err as { message: string }).message
          : String(err);
      res.status(status).json({ message });
    },
  );

  const server = await new Promise<import("node:http").Server>((resolve) => {
    const s = app.listen(0, () => resolve(s));
  });

  try {
    const port = (server.address() as AddressInfo).port;
    const response = await fetch(`http://127.0.0.1:${port}${path}`, init);
    return { status: response.status, body: await response.json() };
  } finally {
    await new Promise<void>((resolve, reject) => {
      server.close((err) => (err ? reject(err) : resolve()));
    });
  }
}

/** The GET route issues two selects in Promise.all: trade list + 24h count. */
const tradesChain = () => ({
  from: () => ({
    innerJoin: () => ({
      where: () => ({
        orderBy: () => ({
          limit: () =>
            Promise.resolve([
              {
                id: 21,
                marketHashName: "AK-47 | Slate (Field-Tested)",
                condition: "field_tested",
                iconUrl: "icon-ak",
                rarity: "Classified",
                isStatTrak: false,
                isSouvenir: true,
                totalPrice: "7.15",
                completedAt: new Date("2026-12-22T10:00:00Z"),
              },
            ]),
        }),
      }),
    }),
  }),
});

const trades24hChain = (count: number) => ({
  from: () => ({
    where: () => Promise.resolve([{ count }]),
  }),
});

describe("market routes", () => {
  beforeEach(() => {
    mocks.selectMock.mockReset();
  });

  afterEach(() => {
    vi.clearAllMocks();
  });

  it("returns recent completed trades with numeric price, ISO time and 24h stats", async () => {
    mocks.selectMock.mockImplementation((fields: Record<string, unknown>) =>
      "count" in fields ? trades24hChain(5) : tradesChain(),
    );

    const res = await request("/api/v1/market/recent-trades");
    expect(res.status).toBe(200);
    const body = res.body as {
      trades: Array<Record<string, unknown>>;
      stats: { trades24h: number };
    };
    expect(body.trades).toHaveLength(1);
    expect(body.trades[0].totalPrice).toBeCloseTo(7.15);
    expect(body.trades[0].completedAt).toBe("2026-12-22T10:00:00.000Z");
    expect(body.stats).toEqual({ trades24h: 5 });
    // No user identity in the public feed.
    expect(JSON.stringify(body)).not.toContain("buyerId");
    expect(JSON.stringify(body)).not.toContain("sellerId");
  });

  it("propagates database failures as 500", async () => {
    mocks.selectMock.mockImplementation(() => {
      throw new Error("db down");
    });
    const res = await request("/api/v1/market/recent-trades");
    expect(res.status).toBe(500);
  });
});
