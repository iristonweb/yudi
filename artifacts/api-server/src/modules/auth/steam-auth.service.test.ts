import { describe, it, expect, vi, afterEach } from "vitest";
import type { Request } from "express";

vi.mock("@workspace/db", () => ({
  db: {},
}));

import { steamAuthService } from "./steam-auth.service.js";

const STEAM_ID = "76561199000000000";

interface ReqOptions {
  rawUrl?: string;
  query?: Record<string, string | string[]>;
}

function makeReq(options: ReqOptions = {}): Request {
  return {
    originalUrl: options.rawUrl,
    url: options.rawUrl,
    query: options.query ?? {},
  } as unknown as Request;
}

/** A realistic Steam id_res redirect (op_endpoint/ns valid, sig mix of + and %2F/%3D). */
function steamCallbackUrl(overrides: { sig?: string; extra?: string } = {}): string {
  const sig = overrides.sig ?? "abc+def%2Fgh%3D";
  return (
    "/api/v1/auth/steam/callback" +
    "?openid.ns=http%3A%2F%2Fspecs.openid.net%2Fauth%2F2.0" +
    "&openid.mode=id_res" +
    "&openid.op_endpoint=https%3A%2F%2Fsteamcommunity.com%2Fopenid%2Flogin" +
    "&openid.claimed_id=" +
    encodeURIComponent(`https://steamcommunity.com/openid/id/${STEAM_ID}`) +
    "&openid.identity=" +
    encodeURIComponent("http://specs.openid.net/auth/2.0/identifier_select") +
    "&openid.return_to=" +
    encodeURIComponent(
      "https://yudi-api-server.vercel.app/api/v1/auth/steam/callback",
    ) +
    "&openid.response_nonce=2026-12-17T19%3A00%3A00Zabc" +
    "&openid.assoc_handle=1234567890" +
    "&openid.signed=" +
    encodeURIComponent(
      "signed,op_endpoint,claimed_id,return_to,response_nonce,assoc_handle",
    ) +
    `&openid.sig=${sig}` +
    (overrides.extra ?? "")
  );
}

interface FetchCapture {
  url: string;
  body: URLSearchParams;
}

function mockSteamResponse(
  text: string,
  status = 200,
): { fetchMock: ReturnType<typeof vi.fn>; captures: FetchCapture[] } {
  const captures: FetchCapture[] = [];
  const fetchMock = vi.fn(
    async (url: string, init?: { body?: URLSearchParams }) => {
      captures.push({
        url,
        body: new URLSearchParams(init?.body?.toString() ?? ""),
      });
      return {
        status,
        text: async () => text,
      } as Response;
    },
  );
  globalThis.fetch = fetchMock as unknown as typeof fetch;
  return { fetchMock, captures };
}

const VALID_STEAM_REPLY = "ns:http://specs.openid.net/auth/2.0\nis_valid:true\n";

describe("SteamAuthService.verifyOpenIdAssertion", () => {
  const originalFetch = globalThis.fetch;

  afterEach(() => {
    globalThis.fetch = originalFetch;
  });

  it("returns ok when Steam responds is_valid:true", async () => {
    mockSteamResponse(VALID_STEAM_REPLY);
    const r = await steamAuthService.verifyOpenIdAssertion(
      makeReq({ rawUrl: steamCallbackUrl() }),
    );
    expect(r).toEqual({ ok: true });
  });

  it("preserves a literal '+' in openid.sig when replaying the assertion", async () => {
    const { captures } = mockSteamResponse(VALID_STEAM_REPLY);
    await steamAuthService.verifyOpenIdAssertion(
      makeReq({ rawUrl: steamCallbackUrl({ sig: "Rk+l9u%2Fw%3D%3D" }) }),
    );
    expect(captures).toHaveLength(1);
    // 'Rk+l9u/w==' — qs would have corrupted the literal '+' into a space.
    expect(captures[0].body.get("openid.sig")).toBe("Rk+l9u/w==");
    expect(captures[0].body.get("openid.mode")).toBe("check_authentication");
  });

  it("round-trips a %2B-encoded openid.sig unchanged", async () => {
    const { captures } = mockSteamResponse(VALID_STEAM_REPLY);
    await steamAuthService.verifyOpenIdAssertion(
      makeReq({ rawUrl: steamCallbackUrl({ sig: "Rk%2Bl9u%3D%3D" }) }),
    );
    expect(captures[0].body.get("openid.sig")).toBe("Rk+l9u==");
  });

  it("replays the first occurrence of duplicate openid params", async () => {
    const { captures } = mockSteamResponse(VALID_STEAM_REPLY);
    await steamAuthService.verifyOpenIdAssertion(
      makeReq({
        rawUrl: steamCallbackUrl({ extra: "&openid.sig=evil" }),
      }),
    );
    expect(captures[0].body.get("openid.sig")).toBe("abc+def/gh=");
  });

  it("replays non-sig URL params (return_to, claimed_id) exactly", async () => {
    const { captures } = mockSteamResponse(VALID_STEAM_REPLY);
    await steamAuthService.verifyOpenIdAssertion(
      makeReq({ rawUrl: steamCallbackUrl() }),
    );
    expect(captures[0].body.get("openid.return_to")).toBe(
      "https://yudi-api-server.vercel.app/api/v1/auth/steam/callback",
    );
    expect(captures[0].body.get("openid.claimed_id")).toBe(
      `https://steamcommunity.com/openid/id/${STEAM_ID}`,
    );
    expect(captures[0].body.get("openid.ns")).toBe(
      "http://specs.openid.net/auth/2.0",
    );
  });

  it("falls back to Express req.query when the raw URL is unavailable", async () => {
    const { captures } = mockSteamResponse(VALID_STEAM_REPLY);
    const r = await steamAuthService.verifyOpenIdAssertion(
      makeReq({
        query: {
          "openid.ns": "http://specs.openid.net/auth/2.0",
          "openid.op_endpoint": "https://steamcommunity.com/openid/login",
          "openid.sig": "abc+def/gh=",
          "openid.signed": "signed,op_endpoint",
          "openid.mode": "id_res",
        },
      }),
    );
    expect(r).toEqual({ ok: true });
    expect(captures[0].body.get("openid.sig")).toBe("abc+def/gh=");
  });

  it("rejects early (no Steam round trip) when openid.sig is missing", async () => {
    const { fetchMock } = mockSteamResponse(VALID_STEAM_REPLY);
    const r = await steamAuthService.verifyOpenIdAssertion(
      makeReq({
        rawUrl:
          "/api/v1/auth/steam/callback?openid.ns=" +
          encodeURIComponent("http://specs.openid.net/auth/2.0") +
          "&openid.mode=id_res&openid.op_endpoint=" +
          encodeURIComponent("https://steamcommunity.com/openid/login") +
          "&openid.signed=signed",
      }),
    );
    expect(r).toEqual({ ok: false, reason: "invalid" });
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it("rejects early when openid.ns is not the OpenID 2.0 namespace", async () => {
    const { fetchMock } = mockSteamResponse(VALID_STEAM_REPLY);
    const r = await steamAuthService.verifyOpenIdAssertion(
      makeReq({
        rawUrl: "/api/v1/auth/steam/callback?openid.ns=http%3A%2F%2Fevil.example" +
          "&openid.mode=id_res&openid.op_endpoint=" +
          encodeURIComponent("https://steamcommunity.com/openid/login") +
          "&openid.sig=abc&openid.signed=signed",
      }),
    );
    expect(r).toEqual({ ok: false, reason: "invalid" });
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it("rejects early when openid.op_endpoint is not steamcommunity.com", async () => {
    const { fetchMock } = mockSteamResponse(VALID_STEAM_REPLY);
    const r = await steamAuthService.verifyOpenIdAssertion(
      makeReq({
        rawUrl:
          "/api/v1/auth/steam/callback?openid.ns=" +
          encodeURIComponent("http://specs.openid.net/auth/2.0") +
          "&openid.mode=id_res&openid.op_endpoint=" +
          encodeURIComponent("https://evil.example/openid/login") +
          "&openid.sig=abc&openid.signed=signed",
      }),
    );
    expect(r).toEqual({ ok: false, reason: "invalid" });
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it("returns invalid when Steam answers is_valid:false", async () => {
    mockSteamResponse("ns:http://specs.openid.net/auth/2.0\nis_valid:false\n");
    const r = await steamAuthService.verifyOpenIdAssertion(
      makeReq({ rawUrl: steamCallbackUrl() }),
    );
    expect(r).toEqual({ ok: false, reason: "invalid" });
  });

  it("returns transport when fetch throws", async () => {
    globalThis.fetch = vi.fn(async () => {
      throw new Error("network");
    }) as unknown as typeof fetch;

    const r = await steamAuthService.verifyOpenIdAssertion(
      makeReq({ rawUrl: steamCallbackUrl() }),
    );
    expect(r).toEqual({ ok: false, reason: "transport" });
  });

  it("returns transport when the response body read throws", async () => {
    globalThis.fetch = vi.fn(async () =>
      ({
        status: 200,
        text: async () => {
          throw new Error("read body");
        },
      }) as unknown as Response,
    ) as unknown as typeof fetch;

    const r = await steamAuthService.verifyOpenIdAssertion(
      makeReq({ rawUrl: steamCallbackUrl() }),
    );
    expect(r).toEqual({ ok: false, reason: "transport" });
  });
});

describe("SteamAuthService.extractSteamId", () => {
  it("accepts the classic /openid/id/ claimed_id", () => {
    expect(
      steamAuthService.extractSteamId(
        `https://steamcommunity.com/openid/id/${STEAM_ID}`,
      ),
    ).toBe(STEAM_ID);
  });

  it("accepts the /profiles/ claimed_id shape Steam also sends", () => {
    expect(
      steamAuthService.extractSteamId(
        `https://steamcommunity.com/profiles/${STEAM_ID}`,
      ),
    ).toBe(STEAM_ID);
  });

  it("rejects non-Steam hosts and malformed ids", () => {
    expect(
      steamAuthService.extractSteamId("https://evil.example/openid/id/123"),
    ).toBeNull();
    expect(
      steamAuthService.extractSteamId(
        "https://steamcommunity.com/openid/id/123",
      ),
    ).toBeNull();
    expect(steamAuthService.extractSteamId("garbage")).toBeNull();
  });
});
