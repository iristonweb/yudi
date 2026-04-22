import { afterEach, describe, expect, it, vi } from "vitest";
import type { Request, Response, NextFunction } from "express";
import { requireAuth } from "./auth.js";

const verifyTokenMock = vi.hoisted(() => vi.fn());

vi.mock("../lib/jwt.js", () => ({
  verifyToken: verifyTokenMock,
}));

describe("requireAuth", () => {
  afterEach(() => {
    verifyTokenMock.mockReset();
  });

  it("accepts bearer token from Authorization header", () => {
    verifyTokenMock.mockReturnValue({ userId: 1, steamId: "123" });
    const req = {
      headers: { authorization: "Bearer test-header-token" },
      cookies: {},
    } as unknown as Request;
    const next = vi.fn() as NextFunction;

    requireAuth(req, {} as Response, next);

    expect(verifyTokenMock).toHaveBeenCalledWith("test-header-token");
    expect(next).toHaveBeenCalledWith();
  });

  it("accepts token from HttpOnly cookie when auth header is absent", () => {
    verifyTokenMock.mockReturnValue({ userId: 7, steamId: "7656" });
    const req = {
      headers: {},
      cookies: { yudi_session: "cookie-session-token" },
    } as unknown as Request;
    const next = vi.fn() as NextFunction;

    requireAuth(req, {} as Response, next);

    expect(verifyTokenMock).toHaveBeenCalledWith("cookie-session-token");
    expect(next).toHaveBeenCalledWith();
  });
});
