import { AppError } from "../../core/errors.js";

/**
 * Steam trade offer states as returned by IEconService/GetTradeOffer
 * (`trade_offer_state`). Source: Steam Web API documentation.
 */
export const STEAM_TRADE_OFFER_STATES = {
  1: "invalid",
  2: "active",
  3: "accepted",
  4: "countered",
  5: "expired",
  6: "canceled",
  7: "declined",
  8: "invalid_items",
  9: "created_needs_confirmation",
  10: "in_escrow",
  11: "canceled_by_second_factor",
} as const;

export type SteamTradeOfferStateCode = keyof typeof STEAM_TRADE_OFFER_STATES;
export type SteamTradeOfferStateName =
  (typeof STEAM_TRADE_OFFER_STATES)[SteamTradeOfferStateCode];

export interface SteamOfferSnapshot {
  offerId: string;
  /** null when the offer is not visible to this API key's account (or was purged). */
  stateCode: number | null;
  stateName: string | null;
}

export interface SteamOfferClient {
  getTradeOffer(offerId: string): Promise<SteamOfferSnapshot>;
}

const DEFAULT_STEAM_API_BASE_URL = "https://api.steampowered.com";
const REQUEST_TIMEOUT_MS = 10_000;

/**
 * Explicit fetch response contract to avoid `Response` type collisions in
 * Vercel/TypeScript build environments (same pattern as the inventory sync
 * and OpenID verify clients).
 */
interface FetchHttpResponse {
  readonly ok: boolean;
  readonly status: number;
  json(): Promise<unknown>;
}

/**
 * Read-only Steam Web API client. NOTE: an API key only sees offers where its
 * account is a party (sender or recipient) — attach offers sent to/from the
 * platform's Steam account.
 */
export class SteamWebApiOfferClient implements SteamOfferClient {
  constructor(
    private readonly apiKey: string,
    private readonly baseUrl: string = DEFAULT_STEAM_API_BASE_URL,
  ) {}

  async getTradeOffer(offerId: string): Promise<SteamOfferSnapshot> {
    const url = `${this.baseUrl}/IEconService/GetTradeOffer/v1/?key=${encodeURIComponent(this.apiKey)}&tradeofferid=${encodeURIComponent(offerId)}`;

    const controller = new AbortController();
    const timeout = setTimeout(() => controller.abort(), REQUEST_TIMEOUT_MS);
    try {
      const response = (await fetch(url, {
        signal: controller.signal,
        headers: { Accept: "application/json" },
      })) as FetchHttpResponse;
      if (!response.ok) {
        throw new AppError(
          "STEAM_OFFER_LOOKUP_FAILED",
          `Steam API responded with HTTP ${response.status} for offer ${offerId}`,
          502,
        );
      }

      const body = (await response.json()) as {
        response?: { offer?: { trade_offer_state?: number } | null };
      };
      const stateCode: number | null =
        body.response?.offer?.trade_offer_state ?? null;
      const isKnownState =
        stateCode !== null &&
        Object.prototype.hasOwnProperty.call(STEAM_TRADE_OFFER_STATES, stateCode);
      if (!isKnownState) {
        // Offer not visible to this key (wrong account, purged, or bad id).
        return { offerId, stateCode: null, stateName: null };
      }
      const code = stateCode as SteamTradeOfferStateCode;
      return {
        offerId,
        stateCode: code,
        stateName: STEAM_TRADE_OFFER_STATES[code],
      };
    } catch (err) {
      if (err instanceof AppError) throw err;
      throw new AppError(
        "STEAM_OFFER_LOOKUP_FAILED",
        `Steam API request failed for offer ${offerId}: ${err instanceof Error ? err.message : "unknown error"}`,
        502,
      );
    } finally {
      clearTimeout(timeout);
    }
  }
}

const SIMULATED_OFFER_PREFIXES = ["SIM-", "WDR-"] as const;

/** Offer ids our own executor generates in simulated mode (SIM- and WDR- prefixes). */
export function isSimulatedOfferId(offerId: string): boolean {
  return SIMULATED_OFFER_PREFIXES.some((prefix) => offerId.startsWith(prefix));
}

/** Real Steam trade offer ids are long numeric strings. */
export function isValidSteamOfferId(offerId: string): boolean {
  return /^\d{6,20}$/.test(offerId);
}

/**
 * Returns the real Steam client when STEAM_API_KEY is configured, otherwise
 * null — callers treat null as "verification unavailable" (simulated mode).
 */
export function getSteamOfferClient(): SteamOfferClient | null {
  const apiKey = process.env.STEAM_API_KEY?.trim();
  if (!apiKey) return null;
  const baseUrl = process.env.STEAM_API_BASE_URL?.trim() || DEFAULT_STEAM_API_BASE_URL;
  return new SteamWebApiOfferClient(apiKey, baseUrl);
}
