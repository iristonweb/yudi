import { db } from "@workspace/db";
import { itemsTable, usersTable } from "@workspace/db/schema";
import { eq } from "drizzle-orm";
import { steamInventorySyncService } from "./steam-inventory-sync.service.js";
import { logger } from "../../lib/logger.js";

const FALLBACK_BOT_ITEMS = 1000;

function parseBotSteamIds(): string[] {
  return String(process.env.BOT_STEAM_IDS ?? "")
    .split(",")
    .map((v) => v.trim())
    .filter((v) => /^\d{5,20}$/.test(v));
}

async function ensureBotUser(steamId: string) {
  const existing = await db.query.usersTable.findFirst({
    where: eq(usersTable.steamId, steamId),
  });
  if (existing) return existing;
  const [created] = await db
    .insert(usersTable)
    .values({
      steamId,
      displayName: `BOT_${steamId.slice(-6)}`,
      isActive: true,
    })
    .returning();
  return created!;
}

export class BotInventorySyncService {
  async syncBots() {
    const botSteamIds = parseBotSteamIds();
    if (botSteamIds.length === 0) {
      return { syncedBots: 0, insertedFallbackItems: 0 };
    }
    let insertedFallbackItems = 0;

    for (const steamId of botSteamIds) {
      const bot = await ensureBotUser(steamId);
      try {
        await steamInventorySyncService.syncUserInventory({
          steamId,
          userId: bot.id,
          refresh: true,
        });
      } catch (err) {
        logger.warn(
          { steamId, err: err instanceof Error ? err.message : String(err) },
          "Bot inventory sync failed, seeding fallback inventory",
        );
      }
      const currentItems = await db.query.itemsTable.findMany({
        where: eq(itemsTable.ownerId, bot.id),
      });
      if (currentItems.length >= FALLBACK_BOT_ITEMS) continue;

      const now = Date.now();
      const values = Array.from(
        { length: FALLBACK_BOT_ITEMS - currentItems.length },
        (_, index) => {
          const seed = `${bot.id}-${now}-${index}`;
          return {
            ownerId: bot.id,
            assetId: `bot-${seed}`,
            steamItemId: `class-${(index % 120) + 1}`,
            marketHashName: `AK-47 | Redline (${index % 2 === 0 ? "Field-Tested" : "Minimal Wear"})`,
            iconUrl:
              "https://community.cloudflare.steamstatic.com/economy/image/-9a81dlWLwJ2UUGcVs_nsVtzdOEdt5vKxg8j4OrzYl2oJvZYm3reQpNSt2VfgpxczJHf6n5S0xA/360fx360f",
            inspectUrl: null,
            condition: (index % 2 === 0 ? "field_tested" : "minimal_wear") as
              | "field_tested"
              | "minimal_wear",
            rarity: "Classified",
            isStatTrak: false,
            isSouvenir: false,
            status: "available" as const,
            listedPrice: (8 + (index % 200) / 10).toFixed(2),
            marketBasePrice: (7 + (index % 200) / 10).toFixed(2),
            patternIndex: (index % 1000) + 1,
            stickers: [`Sticker ${(index % 5) + 1}`],
          };
        },
      );
      if (values.length > 0) {
        await db.insert(itemsTable).values(values);
        insertedFallbackItems += values.length;
      }
    }

    return {
      syncedBots: botSteamIds.length,
      insertedFallbackItems,
    };
  }
}

export const botInventorySyncService = new BotInventorySyncService();
