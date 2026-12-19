import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import {
  getSteamOfferClient,
  isSimulatedOfferId,
  isValidSteamOfferId,
  SteamWebApiOfferClient,
} from "./steam-offer-client.js";

const savedEnv: Record<string, string | undefined> = {};
const fetchMock = vi.fn();

beforeEach(() => {
  for (const key of ["STEAM_API_KEY", "STEAM_API_BASE_URL"]) {
    savedEnv[key] = process.env[key];
  }
  vi.stubGlobal("fetch", fetchMock);
});

afterEach(() => {
  for (const [key, value] of Object.entries(savedEnv)) {
    if (value === undefined) {
      delete process.env[key];
    } else {
      process.env[key] = value;
    }
  }
  vi.unstubAllGlobals();
});

describe("offer id helpers", () => {
  it("detects simulated offer ids (SIM-*/WDR-*)", () => {
    expect(isSimulatedOfferId("SIM-42-1700000000")).toBe(true);
    expect(isSimulatedOfferId("WDR-5-1700000000")).toBe(true);
    expect(isSimulatedOfferId("123456789012345678")).toBe(false);
    expect(isSimulatedOfferId("")).toBe(false);
  });

  it("validates real numeric Steam offer ids", () => {
    expect(isValidSteamOfferId("123456789")).toBe(true);
    expect(isValidSteamOfferId("123456789012345678")).toBe(true);
    // too short / too long / non-numeric
    expect(isValidSteamOfferId("12345")).toBe(false);
    expect(isValidSteamOfferId("123456789012345678901")).toBe(false);
    expect(isValidSteamOfferId("SIM-1")).toBe(false);
    expect(isValidSteamOfferId("12a45678")).toBe(false);
  });
});

describe("getSteamOfferClient factory", () => {
  it("returns null without STEAM_API_KEY (simulated mode)", () => {
    delete process.env.STEAM_API_KEY;
    expect(getSteamOfferClient()).toBeNull();
  });

  it("returns the real client with STEAM_API_KEY", () => {
    process.env.STEAM_API_KEY = "test-key";
    const client = getSteamOfferClient();
    expect(client).toBeInstanceOf(SteamWebApiOfferClient);
  });
});

describe("SteamWebApiOfferClient.getTradeOffer", () => {
  it("maps trade_offer_state to a named snapshot", async () => {
    process.env.STEAM_API_KEY = "test-key";
    fetchMock.mockResolvedValueOnce({
      ok: true,
      status: 200,
      json: async () => ({
        response: { offer: { trade_offer_state: 3 } },
      }),
    });

    const snapshot = await getSteamOfferClient()!.getTradeOffer("123456789");

    expect(snapshot).toEqual({
      offerId: "123456789",
      stateCode: 3,
      stateName: "accepted",
    });
    const url = fetchMock.mock.calls[0][0] as string;
    expect(url).toContain("IEconService/GetTradeOffer/v1/");
    expect(url).toContain("key=test-key");
    expect(url).toContain("tradeofferid=123456789");
  });

  it("returns an unknown snapshot when the offer is not visible", async () => {
    process.env.STEAM_API_KEY = "test-key";
    fetchMock.mockResolvedValueOnce({
      ok: true,
      status: 200,
      json: async () => ({ response: {} }),
    });

    const snapshot = await getSteamOfferClient()!.getTradeOffer("42");

    expect(snapshot).toEqual({ offerId: "42", stateCode: null, stateName: null });
  });

  it("throws a mapped AppError on HTTP failure", async () => {
    process.env.STEAM_API_KEY = "test-key";
    fetchMock.mockResolvedValueOnce({ ok: false, status: 403 });

    await expect(
      getSteamOfferClient()!.getTradeOffer("42"),
    ).rejects.toMatchObject({
      code: "STEAM_OFFER_LOOKUP_FAILED",
      statusCode: 502,
    });
  });

  it("throws a mapped AppError on network failure", async () => {
    process.env.STEAM_API_KEY = "test-key";
    fetchMock.mockRejectedValueOnce(new Error("socket hang up"));

    await expect(
      getSteamOfferClient()!.getTradeOffer("42"),
    ).rejects.toMatchObject({ code: "STEAM_OFFER_LOOKUP_FAILED" });
  });
});
