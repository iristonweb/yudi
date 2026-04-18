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

const STEAM_OPENID_ENDPOINT = "https://steamcommunity.com/openid/login";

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

  async findOrCreateUser(steamId: string, profile?: SteamProfile) {
    const existing = await db.query.usersTable.findFirst({
      where: eq(usersTable.steamId, steamId),
    });

    if (existing) {
      logger.info({ steamId, userId: existing.id }, "Existing user logged in");
      return existing;
    }

    const [user] = await db
      .insert(usersTable)
      .values({
        steamId,
        displayName: profile?.displayName ?? `Player_${steamId.slice(-6)}`,
        avatarUrl: profile?.avatarUrl,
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
}

export interface SteamProfile {
  displayName: string;
  avatarUrl?: string;
}

export const steamAuthService = new SteamAuthService();
