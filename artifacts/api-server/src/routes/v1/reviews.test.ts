import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import express from "express";
import type { AddressInfo } from "node:net";

const mocks = vi.hoisted(() => ({
  selectMock: vi.fn(),
  insertValuesMock: vi.fn(),
  onConflictMock: vi.fn(),
  returningMock: vi.fn(),
}));

vi.mock("../../middleware/auth.js", () => ({
  requireAuth: (
    req: express.Request & { user?: Record<string, unknown> },
    _res: express.Response,
    next: express.NextFunction,
  ) => {
    req.user = {
      userId: 9,
      sub: "9",
      steamId: "steam-9",
      iss: "n4r-api",
      aud: "n4r-web",
      iat: 1,
      exp: 9999999999,
    };
    next();
  },
}));

vi.mock("@workspace/db", () => ({
  db: {
    select: mocks.selectMock,
    insert: () => ({
      values: mocks.insertValuesMock,
    }),
  },
}));

import router from "./reviews.js";

async function request(
  path: string,
  init?: RequestInit,
): Promise<{ status: number; body: unknown }> {
  const app = express();
  app.use(express.json());
  app.use("/api/v1/reviews", router);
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

/** The GET route issues two selects in Promise.all: list + aggregate. */
const listChain = () => ({
  from: () => ({
    innerJoin: () => ({
      where: () => ({
        orderBy: () => ({
          limit: () =>
            Promise.resolve([
              {
                id: 3,
                rating: 5,
                text: "Быстрая сделка через бота",
                createdAt: new Date("2026-12-22T09:00:00Z"),
                displayName: "Trader One",
                avatarUrl: "avatar-1",
              },
            ]),
        }),
      }),
    }),
  }),
});

const aggregateChain = (count: number, average: string | null) => ({
  from: () => ({
    where: () =>
      Promise.resolve([{ count, average }]),
  }),
});

describe("reviews routes", () => {
  beforeEach(() => {
    mocks.selectMock.mockReset();
    mocks.insertValuesMock.mockReset();
    mocks.onConflictMock.mockReset();
    mocks.returningMock.mockReset();
  });

  afterEach(() => {
    vi.clearAllMocks();
  });

  it("GET returns reviews with aggregate rating", async () => {
    mocks.selectMock.mockImplementation((fields: Record<string, unknown>) =>
      "count" in fields ? aggregateChain(12, "4.6") : listChain(),
    );

    const res = await request("/api/v1/reviews");
    expect(res.status).toBe(200);
    const body = res.body as {
      ready: boolean;
      reviews: Array<Record<string, unknown>>;
      aggregate: { count: number; averageRating: number | null };
    };
    expect(body.ready).toBe(true);
    expect(body.aggregate).toEqual({ count: 12, averageRating: 4.6 });
    expect(body.reviews[0].author).toEqual({
      displayName: "Trader One",
      avatarUrl: "avatar-1",
    });
  });

  it("GET degrades to an empty payload when the table is not migrated (42P01)", async () => {
    mocks.selectMock.mockImplementation(() => {
      const err = new Error("relation \"reviews\" does not exist");
      (err as { code?: string }).code = "42P01";
      throw err;
    });
    const res = await request("/api/v1/reviews");
    expect(res.status).toBe(200);
    expect(res.body).toEqual({
      ready: false,
      reviews: [],
      aggregate: { count: 0, averageRating: null },
    });
  });

  it("POST validates the rating range", async () => {
    const res = await request("/api/v1/reviews", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ rating: 9, text: "Отличный маркет" }),
    });
    expect(res.status).toBe(422);
  });

  it("POST validates the text length", async () => {
    const res = await request("/api/v1/reviews", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ rating: 5, text: "ок" }),
    });
    expect(res.status).toBe(422);
  });

  it("POST upserts the signed-in user's review", async () => {
    mocks.insertValuesMock.mockReturnValue({
      onConflictDoUpdate: mocks.onConflictMock,
    });
    mocks.onConflictMock.mockReturnValue({
      returning: mocks.returningMock,
    });
    mocks.returningMock.mockResolvedValue([
      {
        id: 7,
        rating: 4,
        text: "Выплата пришла быстро",
        createdAt: new Date("2026-12-22T11:30:00Z"),
      },
    ]);

    const res = await request("/api/v1/reviews", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ rating: 4, text: "Выплата пришла быстро" }),
    });
    expect(res.status).toBe(201);
    const body = res.body as { review: Record<string, unknown> };
    expect(body.review.rating).toBe(4);
    expect(mocks.onConflictMock).toHaveBeenCalledWith(
      expect.objectContaining({ set: expect.objectContaining({ rating: 4 }) }),
    );
  });

  it("POST answers 503 when the reviews table is not migrated yet (42P01)", async () => {
    mocks.insertValuesMock.mockImplementation(() => {
      const err = new Error("relation \"reviews\" does not exist");
      (err as { code?: string }).code = "42P01";
      throw err;
    });
    const res = await request("/api/v1/reviews", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ rating: 5, text: "Хороший маркет" }),
    });
    expect(res.status).toBe(503);
  });
});
