import type { Request } from "express";
import { db } from "@workspace/db";
import { usersTable } from "@workspace/db/schema";
import { eq } from "drizzle-orm";
import { signToken } from "../../lib/jwt.js";
import { logger } from "../../lib/logger.js";

export interface SteamOpenIdParams {
  mode?: string;
  identity?: string;
  claimedId?: string;
}

/** Result of posting the assertion back to Steam (`check_authentication`). */
export type OpenIdVerifyResult =
  | { ok: true }
  | { ok: false; reason: "invalid" | "transport" };

const STEAM_OPENID_ENDPOINT = "https://steamcommunity.com/openid/login";
const STEAM_PROFILE_XML_URL = "https://steamcommunity.com/profiles";

const STEAM_IS_VALID_REGEX = /is_valid\s*:\s*true/i;
const STEAM_OPENID_NS = "http://specs.openid.net/auth/2.0";

/**
 * Steam has historically issued claimed_id in two shapes:
 *   https://steamcommunity.com/openid/id/<steamid64>
 *   https://steamcommunity.com/profiles/<steamid64>
 * Accepting only the first silently fails login when Steam sends the second.
 */
const STEAM_CLAIMED_ID_PATTERN =
  /^https:\/\/steamcommunity\.com\/(?:openid\/id|profiles)\/(\d{17})$/;

/**
 * Decode one raw query component WITHOUT treating '+' as a space.
 * Express parses req.query with `qs`, which decodes a literal '+' as a space;
 * `openid.sig` is Base64 where '+' is a real plus. Corrupting it makes Steam
 * answer `is_valid:false` — the "Steam signature not readable" login failure.
 */
function decodeQueryComponentPreservingPlus(raw: string): string {
  try {
    return decodeURIComponent(raw.replace(/\+/g, "%2B"));
  } catch {
    return raw;
  }
}

/**
 * Parse the raw query string ourselves so the exact bytes Steam signed are
 * replayed byte-for-byte in check_authentication. First occurrence wins,
 * matching how OpenID providers read the first value of a key.
 */
function parseRawQueryPairs(rawQuery: string): Map<string, string> {
  const out = new Map<string, string>();
  for (const pair of rawQuery.split("&")) {
    if (!pair) continue;
    const eq = pair.indexOf("=");
    const rawKey = eq === -1 ? pair : pair.slice(0, eq);
    const rawValue = eq === -1 ? "" : pair.slice(eq + 1);
    const key = decodeQueryComponentPreservingPlus(rawKey);
    if (out.has(key)) continue;
    out.set(key, decodeQueryComponentPreservingPlus(rawValue));
  }
  return out;
}

function getRawQuery(req: Request): string {
  const url = req.originalUrl || req.url || "";
  const idx = url.indexOf("?");
  return idx === -1 ? "" : url.slice(idx + 1);
}

/** Fingerprint of the received assertion — logged when Steam rejects it. */
interface AssertionDiagnostics {
  receivedKeys: string[];
  signedList: string | undefined;
  sig: { length: number; containsWhitespace: boolean; tail: string } | undefined;
  ns: string | undefined;
  opEndpoint: string | undefined;
  returnTo: string | undefined;
}

function assertionDiagnostics(params: Record<string, string>): AssertionDiagnostics {
  const sig = params["openid.sig"];
  return {
    receivedKeys: Object.keys(params).filter((k) => k.startsWith("openid.")),
    signedList: params["openid.signed"],
    sig: sig
      ? {
          length: sig.length,
          containsWhitespace: /\s/.test(sig),
          tail: sig.slice(-4),
        }
      : undefined,
    ns: params["openid.ns"],
    opEndpoint: params["openid.op_endpoint"],
    returnTo: params["openid.return_to"],
  };
}

/** Fetch API response shape (Express also has `Response` — avoid name clash in typings). */
interface FetchHttpResponse {
  readonly status: number;
  text(): Promise<string>;
}

export class SteamAuthService {
  getAuthUrl(returnUrl: string): string {
    const params = new URLSearchParams({
      "openid.ns": "http://specs.openid.net/auth/2.0",
      "openid.mode": "checkid_setup",
      "openid.return_to": returnUrl,
      "openid.realm": new URL(returnUrl).origin,
      "openid.identity":
        "http://specs.openid.net/auth/2.0/identifier_select",
      "openid.claimed_id":
        "http://specs.openid.net/auth/2.0/identifier_select",
    });

    return `${STEAM_OPENID_ENDPOINT}?${params.toString()}`;
  }

  extractSteamId(claimedId: string): string | null {
    const match = STEAM_CLAIMED_ID_PATTERN.exec(claimedId);
    return match?.[1] ?? null;
  }

  /**
   * OpenID 2.0: POST all openid.* params back to Steam with mode check_authentication.
   * Required so the callback cannot be forged.
   *
   * Parameters are re-parsed from the RAW query string (not Express's qs-parsed
   * req.query) so a literal '+' inside the Base64 openid.sig survives transport;
   * qs would decode it to a space and Steam would reject the signature. Falls back
   * to req.query only when the raw URL is unavailable on the runtime adapter.
   */
  async verifyOpenIdAssertion(req: Request): Promise<OpenIdVerifyResult> {
    const rawParams = parseRawQueryPairs(getRawQuery(req));
    let params: Record<string, string>;
    if (![...rawParams.keys()].some((key) => key.startsWith("openid."))) {
      params = {};
      for (const [key, value] of Object.entries(req.query)) {
        if (!key.startsWith("openid.")) continue;
        const v = Array.isArray(value) ? value[0] : value;
        if (v === undefined || v === null) continue;
        params[key] = String(v);
      }
    } else {
      params = Object.fromEntries(rawParams);
    }

    // Sanity checks before the round trip — catch mangled redirects deterministically.
    if (!params["openid.sig"] || !params["openid.signed"]) {
      logger.warn(
        assertionDiagnostics(params),
        "Steam assertion missing openid.sig/openid.signed — signature cannot be read",
      );
      return { ok: false, reason: "invalid" };
    }
    if (params["openid.ns"] !== STEAM_OPENID_NS) {
      logger.warn(
        assertionDiagnostics(params),
        "Steam assertion openid.ns mismatch — not an OpenID 2.0 Steam response",
      );
      return { ok: false, reason: "invalid" };
    }
    if (params["openid.op_endpoint"] !== STEAM_OPENID_ENDPOINT) {
      logger.warn(
        assertionDiagnostics(params),
        "Steam assertion openid.op_endpoint mismatch — not issued by steamcommunity.com",
      );
      return { ok: false, reason: "invalid" };
    }

    const body = new URLSearchParams();
    for (const [key, value] of Object.entries(params)) {
      body.set(key, value);
    }
    body.set("openid.mode", "check_authentication");

    const controller = new AbortController();
    const timeoutId = setTimeout(() => controller.abort(), 15_000);
    let steamHttpResponse: FetchHttpResponse;
    let text: string;
    try {
      steamHttpResponse = (await globalThis.fetch(STEAM_OPENID_ENDPOINT, {
        method: "POST",
        headers: { "Content-Type": "application/x-www-form-urlencoded" },
        body,
        signal: controller.signal,
      })) as FetchHttpResponse;
      text = await steamHttpResponse.text();
    } catch (err) {
      logger.warn(
        { err: err instanceof Error ? err.message : String(err) },
        "Steam OpenID check_authentication request failed",
      );
      return { ok: false, reason: "transport" };
    } finally {
      clearTimeout(timeoutId);
    }
    const valid = STEAM_IS_VALID_REGEX.test(text);
    if (!valid) {
      logger.warn(
        {
          httpStatus: steamHttpResponse.status,
          steamBodyPreview: text.slice(0, 500),
          ...assertionDiagnostics(params),
        },
        "Steam OpenID check_authentication rejected the assertion",
      );
      return { ok: false, reason: "invalid" };
    }
    return { ok: true };
  }

  async findOrCreateUser(steamId: string, profile?: SteamProfile) {
    const resolvedProfile = profile ?? (await this.fetchSteamProfile(steamId));
    const existing = await db.query.usersTable.findFirst({
      where: eq(usersTable.steamId, steamId),
    });

    if (existing) {
      const updates: Partial<typeof usersTable.$inferInsert> = {};
      if (
        resolvedProfile?.displayName &&
        (existing.displayName.startsWith("Player_") ||
          existing.displayName !== resolvedProfile.displayName)
      ) {
        updates.displayName = resolvedProfile.displayName;
      }
      if (resolvedProfile?.avatarUrl && existing.avatarUrl !== resolvedProfile.avatarUrl) {
        updates.avatarUrl = resolvedProfile.avatarUrl;
      }
      if (Object.keys(updates).length > 0) {
        const [updated] = await db
          .update(usersTable)
          .set(updates)
          .where(eq(usersTable.id, existing.id))
          .returning();
        if (updated) {
          logger.info(
            { steamId, userId: updated.id },
            "Updated existing user profile from Steam",
          );
          return updated;
        }
      }
      logger.info({ steamId, userId: existing.id }, "Existing user logged in");
      return existing;
    }

    const [user] = await db
      .insert(usersTable)
      .values({
        steamId,
        displayName: resolvedProfile?.displayName ?? `Player_${steamId.slice(-6)}`,
        avatarUrl: resolvedProfile?.avatarUrl,
      })
      .returning();

    logger.info({ steamId, userId: user?.id }, "New user created via Steam");
    return user;
  }

  issueToken(user: { id: number; steamId: string }): string {
    return signToken({
      sub: user.steamId,
      userId: user.id,
      steamId: user.steamId,
    });
  }

  private decodeXmlText(value: string): string {
    return value
      .replace(/&amp;/g, "&")
      .replace(/&lt;/g, "<")
      .replace(/&gt;/g, ">")
      .replace(/&quot;/g, '"')
      .replace(/&#39;/g, "'");
  }

  private parseSteamXmlTag(xml: string, tagName: string): string | undefined {
    const match = new RegExp(
      `<${tagName}>(?:<!\\[CDATA\\[)?([\\s\\S]*?)(?:\\]\\]>)?<\\/${tagName}>`,
      "i",
    ).exec(xml);
    const value = match?.[1]?.trim();
    if (!value) return undefined;
    return this.decodeXmlText(value);
  }

  private async fetchSteamProfile(steamId: string): Promise<SteamProfile | undefined> {
    const controller = new AbortController();
    const timeoutId = setTimeout(() => controller.abort(), 10_000);
    try {
      const response = (await globalThis.fetch(
        `${STEAM_PROFILE_XML_URL}/${steamId}?xml=1`,
        {
          method: "GET",
          signal: controller.signal,
        },
      )) as FetchHttpResponse;
      if (response.status >= 400) {
        logger.warn(
          { steamId, status: response.status },
          "Steam profile fetch failed with non-success status",
        );
        return undefined;
      }
      const xml = await response.text();
      const displayName = this.parseSteamXmlTag(xml, "steamID");
      if (!displayName) return undefined;
      const avatarUrl =
        this.parseSteamXmlTag(xml, "avatarFull") ??
        this.parseSteamXmlTag(xml, "avatarMedium") ??
        this.parseSteamXmlTag(xml, "avatarIcon");
      return { displayName, avatarUrl };
    } catch (err) {
      logger.warn(
        { steamId, err: err instanceof Error ? err.message : String(err) },
        "Steam profile fetch failed",
      );
      return undefined;
    } finally {
      clearTimeout(timeoutId);
    }
  }
}

export interface SteamProfile {
  displayName: string;
  avatarUrl?: string;
}

export const steamAuthService = new SteamAuthService();
