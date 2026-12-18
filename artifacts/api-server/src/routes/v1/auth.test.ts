import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import express from "express";
import type { AddressInfo } from "node:net";

const mocks = vi.hoisted(() => ({
  requestCodeMock: vi.fn(),
  verifyCodeMock: vi.fn(),
  isTwoFactorEnabledMock: vi.fn(),
  setTwoFactorEnabledMock: vi.fn(),
  createTwoFactorChallengeMock: vi.fn(),
  notifyMock: vi.fn(),
  notifyEmailMock: vi.fn(),
  userFindFirstMock: vi.fn(),
  updateSetMock: vi.fn(),
  updateWhereMock: vi.fn(),
  updateReturningMock: vi.fn(),
}));

vi.mock("../../middleware/auth.js", () => ({
  requireAuth: (
    req: express.Request & { user?: Record<string, unknown> },
    _res: express.Response,
    next: express.NextFunction,
  ) => {
    req.user = {
      userId: 7,
      sub: "7",
      steamId: "steam-7",
      iss: "n4r-api",
      aud: "n4r-web",
      iat: 1,
      exp: 9999999999,
    };
    next();
  },
}));

vi.mock("../../modules/auth/steam-auth.service.js", () => ({
  steamAuthService: {
    getAuthUrl: vi.fn(() => "https://steamcommunity.com/openid/login"),
    verifyOpenIdAssertion: vi.fn(),
    extractSteamId: vi.fn(),
    findOrCreateUser: vi.fn(),
    issueToken: vi.fn(),
  },
}));

vi.mock("../../core/request-origin.js", () => ({
  getPublicRequestOrigin: vi.fn(() => ({ protocol: "https", host: "api.example.com" })),
}));

vi.mock("../../modules/auth/session-cookie.js", () => ({
  getSessionCookieDomain: vi.fn(() => undefined),
  getSessionCookieName: vi.fn(() => "yudi_session"),
  getSessionCsrfCookieName: vi.fn(() => "yudi_session_csrf"),
  getSessionSameSite: vi.fn(() => "lax"),
  getSessionTtlSeconds: vi.fn(() => 3600),
  shouldUseSecureCookies: vi.fn(() => false),
}));

vi.mock("../../modules/auth/email-verification.service.js", () => ({
  emailVerificationService: {
    requestCode: mocks.requestCodeMock,
    verifyCode: mocks.verifyCodeMock,
  },
}));

vi.mock("../../modules/security/two-factor.service.js", () => ({
  twoFactorService: {
    isEnabled: mocks.isTwoFactorEnabledMock,
    setEnabled: mocks.setTwoFactorEnabledMock,
    createChallenge: mocks.createTwoFactorChallengeMock,
  },
}));

vi.mock("../../modules/notifications/notification.service.js", () => ({
  notificationService: {
    notify: mocks.notifyMock,
    notifyEmail: mocks.notifyEmailMock,
  },
}));

vi.mock("@workspace/db", () => ({
  db: {
    query: {
      usersTable: {
        findFirst: mocks.userFindFirstMock,
      },
    },
    update: () => ({
      set: mocks.updateSetMock,
    }),
  },
}));

import router from "./auth.js";
import { steamAuthService } from "../../modules/auth/steam-auth.service.js";
import { getPublicRequestOrigin } from "../../core/request-origin.js";

async function request(
  path: string,
  init?: RequestInit,
): Promise<{ status: number; body: unknown; location: string | null }> {
  const app = express();
  app.use(express.json());
  app.use("/api/v1/auth", router);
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
        typeof (err as { message?: unknown }).message === "string"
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
    const response = await fetch(`http://127.0.0.1:${port}${path}`, {
      ...init,
      redirect: "manual",
    });
    let body: unknown = null;
    try {
      body = await response.json();
    } catch {
      body = null;
    }
    return {
      status: response.status,
      body,
      location: response.headers.get("location"),
    };
  } finally {
    await new Promise<void>((resolve, reject) => {
      server.close((err) => (err ? reject(err) : resolve()));
    });
  }
}

describe("auth routes", () => {
  const savedEnv: Record<string, string | undefined> = {};

  beforeEach(() => {
    for (const key of ["FRONTEND_URL", "API_PUBLIC_URL", "DATABASE_URL"]) {
      savedEnv[key] = process.env[key];
    }
    process.env.FRONTEND_URL = "https://app.example.com";
    mocks.requestCodeMock.mockReset();
    mocks.verifyCodeMock.mockReset();
    mocks.isTwoFactorEnabledMock.mockReset();
    mocks.setTwoFactorEnabledMock.mockReset();
    mocks.createTwoFactorChallengeMock.mockReset();
    mocks.notifyMock.mockReset();
    mocks.notifyEmailMock.mockReset();
    mocks.userFindFirstMock.mockReset();
    mocks.updateSetMock.mockReset();
    mocks.updateWhereMock.mockReset();
    mocks.updateReturningMock.mockReset();
    mocks.updateSetMock.mockReturnValue({
      where: mocks.updateWhereMock,
    });
    mocks.updateWhereMock.mockReturnValue({
      returning: mocks.updateReturningMock,
    });
  });

  afterEach(() => {
    for (const [key, value] of Object.entries(savedEnv)) {
      if (value === undefined) {
        delete process.env[key];
      } else {
        process.env[key] = value;
      }
    }
    vi.clearAllMocks();
  });

  it("requests email verification code", async () => {
    mocks.requestCodeMock.mockResolvedValue({
      code: "123456",
      expiresAt: Date.now() + 60_000,
    });

    const res = await request("/api/v1/auth/email/request-verification", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ email: "user@example.com" }),
    });

    expect(res.status).toBe(201);
    expect(mocks.requestCodeMock).toHaveBeenCalledWith(7, "user@example.com");
    expect(mocks.notifyEmailMock).toHaveBeenCalledTimes(1);
  });

  it("verifies email code and updates user", async () => {
    mocks.verifyCodeMock.mockResolvedValue(true);
    mocks.updateReturningMock.mockResolvedValue([{ email: "user@example.com" }]);

    const res = await request("/api/v1/auth/email/verify", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ email: "user@example.com", code: "123456" }),
    });

    expect(res.status).toBe(200);
    expect(mocks.verifyCodeMock).toHaveBeenCalledWith(7, "user@example.com", "123456");
    expect(mocks.updateSetMock).toHaveBeenCalledTimes(1);
    expect(mocks.notifyMock).toHaveBeenCalledTimes(1);
  });

  it("enables two-factor", async () => {
    const res = await request("/api/v1/auth/2fa/challenge", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ enabled: true }),
    });
    expect(res.status).toBe(200);
    expect(mocks.setTwoFactorEnabledMock).toHaveBeenCalledWith(7, true);
    expect(mocks.notifyMock).toHaveBeenCalledTimes(1);
  });

  it("returns 409 when challenge requested while 2FA disabled", async () => {
    mocks.isTwoFactorEnabledMock.mockResolvedValue(false);
    const res = await request("/api/v1/auth/2fa/challenge", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({}),
    });
    expect(res.status).toBe(409);
  });

  it("creates two-factor challenge when enabled", async () => {
    mocks.isTwoFactorEnabledMock.mockResolvedValue(true);
    mocks.createTwoFactorChallengeMock.mockResolvedValue({
      code: "654321",
      expiresAt: Date.now() + 60_000,
    });
    const res = await request("/api/v1/auth/2fa/challenge", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({}),
    });
    expect(res.status).toBe(200);
    expect(mocks.createTwoFactorChallengeMock).toHaveBeenCalledWith(7);
    expect(mocks.notifyEmailMock).toHaveBeenCalledTimes(1);
  });

  it("builds steam url with the pinned API_PUBLIC_URL when set", async () => {
    process.env.API_PUBLIC_URL = "https://api.example.com";
    vi.mocked(steamAuthService.getAuthUrl).mockImplementation(
      (returnUrl: string) => returnUrl,
    );

    const res = await request("/api/v1/auth/steam/url");

    expect(res.status).toBe(200);
    expect((res.body as { url: string }).url).toBe(
      "https://api.example.com/api/v1/auth/steam/callback",
    );
  });

  it("falls back to the request origin for the steam url when API_PUBLIC_URL is unset", async () => {
    delete process.env.API_PUBLIC_URL;
    vi.mocked(getPublicRequestOrigin).mockReturnValue({
      protocol: "http",
      host: "api.local.test",
    });
    vi.mocked(steamAuthService.getAuthUrl).mockImplementation(
      (returnUrl: string) => returnUrl,
    );

    const res = await request("/api/v1/auth/steam/url");

    expect(res.status).toBe(200);
    expect((res.body as { url: string }).url).toBe(
      "http://api.local.test/api/v1/auth/steam/callback",
    );
  });

  it("redirects with STEAM_SIGNATURE_INVALID when Steam rejects the signature", async () => {
    vi.mocked(steamAuthService.verifyOpenIdAssertion).mockResolvedValue({
      ok: false,
      reason: "invalid",
    });

    const res = await request("/api/v1/auth/steam/callback?openid.mode=id_res");

    expect(res.status).toBe(302);
    expect(res.location).toBe(
      "https://app.example.com/auth?error=STEAM_SIGNATURE_INVALID",
    );
  });

  it("redirects with STEAM_VERIFY_FAILED on transport failure", async () => {
    vi.mocked(steamAuthService.verifyOpenIdAssertion).mockResolvedValue({
      ok: false,
      reason: "transport",
    });

    const res = await request("/api/v1/auth/steam/callback?openid.mode=id_res");

    expect(res.status).toBe(302);
    expect(res.location).toBe(
      "https://app.example.com/auth?error=STEAM_VERIFY_FAILED",
    );
  });
});
