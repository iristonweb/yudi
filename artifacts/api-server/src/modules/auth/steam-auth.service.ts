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
    const match = /https:\/\/steamcommunity\.com\/openid\/id\/(\d+)/.exec(
      claimedId,
    );
    return match?.[1] ?? null;
  }

  /**
   * OpenID 2.0: POST all openid.* params back to Steam with mode check_authentication.
   * Required so the callback cannot be forged.
   */
  async verifyOpenIdAssertion(req: Request): Promise<OpenIdVerifyResult> {
    const body = new URLSearchParams();
    for (const [key, value] of Object.entries(req.query)) {
      if (!key.startsWith("openid.")) continue;
      const v = Array.isArray(value) ? value[0] : value;
      if (v === undefined) continue;
      body.append(key, String(v));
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
          bodyPreview: text.slice(0, 500),
        },
        "Steam OpenID check_authentication response not valid",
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
