import { describe, it, expect, vi, afterEach } from "vitest";
import type { Request } from "express";

vi.mock("@workspace/db", () => ({
  db: {},
}));

import { steamAuthService } from "./steam-auth.service.js";

function makeReq(query: Record<string, string | string[]>): Request {
  return { query } as Request;
}

describe("SteamAuthService.verifyOpenIdAssertion", () => {
  const originalFetch = globalThis.fetch;

  afterEach(() => {
    globalThis.fetch = originalFetch;
  });

  it("returns ok when Steam responds is_valid:true", async () => {
    globalThis.fetch = vi.fn(
      async () =>
        ({
          status: 200,
          text: async () =>
            "ns:http://specs.openid.net/auth/2.0\nis_valid:true\n",
        }) as Response,
    ) as unknown as typeof fetch;

    const r = await steamAuthService.verifyOpenIdAssertion(
      makeReq({
        "openid.mode": "id_res",
        "openid.claimed_id":
          "https://steamcommunity.com/openid/id/76561199000000000",
      }),
    );
    expect(r).toEqual({ ok: true });
  });

  it("returns invalid when assertion is not valid", async () => {
    globalThis.fetch = vi.fn(
      async () =>
        ({
          status: 200,
          text: async () => "is_valid:false\n",
        }) as Response,
    ) as unknown as typeof fetch;

    const r = await steamAuthService.verifyOpenIdAssertion(
      makeReq({ "openid.mode": "id_res" }),
    );
    expect(r).toEqual({ ok: false, reason: "invalid" });
  });

  it("returns transport when fetch throws", async () => {
    globalThis.fetch = vi.fn(async () => {
      throw new Error("network");
    }) as unknown as typeof fetch;

    const r = await steamAuthService.verifyOpenIdAssertion(makeReq({}));
    expect(r).toEqual({ ok: false, reason: "transport" });
  });

  it("returns transport when response body read throws", async () => {
    globalThis.fetch = vi.fn(
      async () =>
        ({
          status: 200,
          text: async () => {
            throw new Error("read body");
          },
        }) as unknown as Response,
    ) as unknown as typeof fetch;

    const r = await steamAuthService.verifyOpenIdAssertion(makeReq({}));
    expect(r).toEqual({ ok: false, reason: "transport" });
  });
});
