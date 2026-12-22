import { afterEach, describe, expect, it, vi } from "vitest";
import type { Request, Response, NextFunction } from "express";
import { isAdminUser, requireAdmin } from "./admin.js";

/** The pinned project-owner Steam ID (see OWNER_STEAM_ID in admin.ts). */
const OWNER_STEAM_ID = "76561199160535017";

const makeReq = (user: {
  userId?: number;
  steamId?: string;
} | undefined): Request =>
  ({ user }) as unknown as Request;

const run = (req: Request): ReturnType<typeof vi.fn> => {
  const next = vi.fn() as unknown as NextFunction & ReturnType<typeof vi.fn>;
  requireAdmin(req, {} as Response, next);
  return next;
};

describe("isAdminUser", () => {
  afterEach(() => {
    delete process.env["ADMIN_STEAM_IDS"];
    delete process.env["ADMIN_USER_IDS"];
  });

  it("grants the pinned project owner by Steam id without any env config", () => {
    expect(isAdminUser(undefined, OWNER_STEAM_ID)).toBe(true);
  });

  it("grants admins listed in ADMIN_STEAM_IDS", () => {
    process.env["ADMIN_STEAM_IDS"] = "111, 222";
    expect(isAdminUser(null, "222")).toBe(true);
    expect(isAdminUser(null, "333")).toBe(false);
  });

  it("grants admins listed in ADMIN_USER_IDS", () => {
    process.env["ADMIN_USER_IDS"] = "42, 43";
    expect(isAdminUser(42, null)).toBe(true);
    expect(isAdminUser(44, null)).toBe(false);
  });

  it("rejects unknown users", () => {
    expect(isAdminUser(999, "steam-unknown")).toBe(false);
    expect(isAdminUser(undefined, undefined)).toBe(false);
  });
});

describe("requireAdmin", () => {
  afterEach(() => {
    delete process.env["ADMIN_STEAM_IDS"];
    delete process.env["ADMIN_USER_IDS"];
  });

  it("passes the owner through", () => {
    const next = run(makeReq({ userId: 1, steamId: OWNER_STEAM_ID }));
    expect(next).toHaveBeenCalledWith();
  });

  it("rejects a regular user with ForbiddenError", () => {
    const next = run(makeReq({ userId: 2, steamId: "76561199160535999" }));
    expect(next).toHaveBeenCalledTimes(1);
    const err = next.mock.calls[0][0] as { statusCode?: number; message?: string };
    expect(err?.statusCode).toBe(403);
    expect(err?.message).toBe("Admin access required");
  });

  it("rejects an unauthenticated request", () => {
    const next = run(makeReq(undefined));
    expect(next).toHaveBeenCalledTimes(1);
    const err = next.mock.calls[0][0] as { statusCode?: number };
    expect(err?.statusCode).toBe(403);
  });
});
