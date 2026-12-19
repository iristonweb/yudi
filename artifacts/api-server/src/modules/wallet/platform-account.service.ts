import { db } from "@workspace/db";
import { usersTable } from "@workspace/db/schema";
import { eq } from "drizzle-orm";

/**
 * Steam ID reserved for the platform's own system account. Real Steam IDs are
 * 17-digit numbers, so this value can never collide with an actual user.
 */
const PLATFORM_STEAM_ID = "SYSTEM";
const PLATFORM_DISPLAY_NAME = "YUDI Platform";

let cachedPlatformUserId: number | null = null;
let platformUserIdPromise: Promise<number> | null = null;

async function resolvePlatformUserId(): Promise<number> {
  const existing = await db.query.usersTable.findFirst({
    where: eq(usersTable.steamId, PLATFORM_STEAM_ID),
  });
  if (existing) return existing.id;

  try {
    const [created] = await db
      .insert(usersTable)
      .values({
        steamId: PLATFORM_STEAM_ID,
        displayName: PLATFORM_DISPLAY_NAME,
        isActive: true,
      })
      .returning();
    return created!.id;
  } catch (err) {
    // Lost an insert race on the unique steam_id — the winner's row wins.
    const raced = await db.query.usersTable.findFirst({
      where: eq(usersTable.steamId, PLATFORM_STEAM_ID),
    });
    if (raced) return raced.id;
    throw err;
  }
}

/**
 * Lazily-bootstrapped system user that owns the platform revenue account.
 * Marketplace fees (liquidity fee + spread) are credited to this account on
 * every completed trade, so platform revenue is visible in the wallet ledger
 * instead of silently leaking to sellers.
 */
export const platformAccountService = {
  async getPlatformUserId(): Promise<number> {
    if (cachedPlatformUserId !== null) return cachedPlatformUserId;
    platformUserIdPromise ??= resolvePlatformUserId()
      .then((id) => {
        cachedPlatformUserId = id;
        return id;
      })
      .catch((err: unknown) => {
        platformUserIdPromise = null;
        throw err;
      });
    return platformUserIdPromise;
  },
};
