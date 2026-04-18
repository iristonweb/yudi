/**
 * Seeds a demo seller user and marketplace items. Requires DATABASE_URL.
 * Usage: pnpm --filter @workspace/scripts exec tsx ./src/seed-marketplace-items.ts
 */
import { db } from "@workspace/db";
import { usersTable, itemsTable } from "@workspace/db/schema";
import { eq } from "drizzle-orm";

const DEMO_STEAM_ID = "76561198000000001";

const DEMO_ITEMS: Array<{
  assetId: string;
  steamItemId: string;
  marketHashName: string;
  iconUrl: string | null;
  condition: "field_tested" | "minimal_wear" | "factory_new";
  marketBasePrice: string;
}> = [
  {
    assetId: "seed-1",
    steamItemId: "steam-1",
    marketHashName: "AK-47 | Redline (Field-Tested)",
    iconUrl:
      "-9a81dlWLwJ2UUGcVs_nsVtzdOEdtWwKGZZLQHTxDZ7I56KU0Zwwo4NUX4oFJZEHLbXH5ApeO4YmlhxYQknCRvCo04DEVlxkKgpot7HxfDhjxszJemkV09-5lpKKqPrxN7LEmyVQ7MEpiLuSrYmnjQO3-UdsZGHyd4_Bd1RvNQ7T_FDrw-_ng5Pu75iY1zI97bhLsvQz/256x256",
    condition: "field_tested",
    marketBasePrice: "24.50",
  },
  {
    assetId: "seed-2",
    steamItemId: "steam-2",
    marketHashName: "AWP | Dragon Lore (Field-Tested)",
    iconUrl:
      "-9a81dlWLwJ2UUGcVs_nsVtzdOEdtWwKGZZLQHTxDZ7I56KU0Zwwo4NUX4oFJZEHLbXH5ApeO4YmlhxYQknCRvCo04DEVlxkKgpot621FAR17P7NdTRH-t26q4SZlvD7PYTQgXtu5cB1g_zMu9zw3g2yrkVtZ2r6IoSVdAU-ZVrY_lS6lb_ogsDqu57NmCQ27iJx53nD30vgUTXWscs/256x256",
    condition: "field_tested",
    marketBasePrice: "1899.00",
  },
  {
    assetId: "seed-3",
    steamItemId: "steam-3",
    marketHashName: "M4A4 | Howl (Minimal Wear)",
    iconUrl:
      "-9a81dlWLwJ2UUGcVs_nsVtzdOEdtWwKGZZLQHTxDZ7I56KU0Zwwo4NUX4oFJZEHLbXH5ApeO4YmlhxYQknCRvCo04DEVlxkKgpou-6kejhjxszFJTwT09S5g4yCmfDLP7LWnn8f65Mli7DH9tXziQTgqUY4YmmnINSUJwQ-YVnT_wS7yOzngMW07ZrOmmwj5HeObpQQtA/256x256",
    condition: "minimal_wear",
    marketBasePrice: "1250.00",
  },
  {
    assetId: "seed-4",
    steamItemId: "steam-4",
    marketHashName: "Glock-18 | Fade (Factory New)",
    iconUrl:
      "-9a81dlWLwJ2UUGcVs_nsVtzdOEdtWwKGZZLQHTxDZ7I56KU0Zwwo4NUX4oFJZEHLbXH5ApeO4YmlhxYQknCRvCo04DEVlxkKgposbaqKAxf0vL3dzxG6eO6nYeDg7miYr7VlWgHscN32LyT8dmm31XgrxdtZzvzJYDGIFM2Y16D-FfvlOu9m9bi66Oq9HyE/256x256",
    condition: "factory_new",
    marketBasePrice: "420.00",
  },
  {
    assetId: "seed-5",
    steamItemId: "steam-5",
    marketHashName: "Desert Eagle | Blaze (Factory New)",
    iconUrl:
      "https://community.steamstatic.com/economy/image/-9a81dlWLwJ2UUGcVs_nsVtzdOEdtWwKGZZLQHTxDZ7I56KU0Zwwo4NUX4oFJZEHLbXH5ApeO4YmlhxYQknCRvCo04DEVlxkKgposr-kLAtl7PLJTjtO7dGzh7-HnvD8J_XVkjoFuMYiiLqUrI-k3le3r0s5amj7d9eTI1I-M1rW-Fm_xO-50Jfvot2XnhS4_w8U/256x256",
    condition: "factory_new",
    marketBasePrice: "89.00",
  },
  {
    assetId: "seed-6",
    steamItemId: "steam-6",
    marketHashName: "USP-S | Kill Confirmed (Minimal Wear)",
    iconUrl:
      "-9a81dlWLwJ2UUGcVs_nsVtzdOEdtWwKGZZLQHTxDZ7I56KU0Zwwo4NUX4oFJZEHLbXH5ApeO4YmlhxYQknCRvCo04DEVlxkKgpoo6m1FBRp3_bGcjhQ09-jq5WYh8j_OrfdqWhe5sN4mOTE8bP5gVO8v109YDj0do7Dcw9taA6C81K_k-_n1pfp6MnOnSZhu3Qm4SrfzBbkg01McKUx0iC2I2fd/256x256",
    condition: "minimal_wear",
    marketBasePrice: "45.00",
  },
  {
    assetId: "seed-7",
    steamItemId: "steam-7",
    marketHashName: "AK-47 | Vulcan (Minimal Wear)",
    iconUrl:
      "-9a81dlWLwJ2UUGcVs_nsVtzdOEdtWwKGZZLQHTxDZ7I56KU0Zwwo4NUX4oFJZEHLbXH5ApeO4YmlhxYQknCRvCo04DEVlxkKgpot7HxfDhjxszJemkV09-5lpKKqPrxN7LEno-AvsJ9g-3Io76iiAGy_xFqYGiic9KScAJvaFvT-gO2k-i7jJG-u8jNnWJa/256x256",
    condition: "minimal_wear",
    marketBasePrice: "62.00",
  },
  {
    assetId: "seed-8",
    steamItemId: "steam-8",
    marketHashName: "AWP | Asiimov (Field-Tested)",
    iconUrl:
      "-9a81dlWLwJ2UUGcVs_nsVtzdOEdtWwKGZZLQHTxDZ7I56KU0Zwwo4NUX4oFJZEHLbXH5ApeO4YmlhxYQknCRvCo04DEVlxkKgpot621FAR17P7NdTRH-t26q4SZlvD7PYTZwj8JvJwnjanH9I2h3AW3-hVoYz7zLI7Acw85Z1nT-le9wLq70MKuvJiXnhS4_w8U/256x256",
    condition: "field_tested",
    marketBasePrice: "38.50",
  },
  {
    assetId: "seed-9",
    steamItemId: "steam-9",
    marketHashName: "P250 | Asiimov (Field-Tested)",
    iconUrl:
      "-9a81dlWLwJ2UUGcVs_nsVtzdOEdtWwKGZZLQHTxDZ7I56KU0Zwwo4NUX4oFJZEHLbXH5ApeO4YmlhxYQknCRvCo04DEVlxkKgpopujwezhjxszYI2gS092lnYmGmOHLPr7Vn35cpsB0j7qZoNn32QW2-xJoYGHzd9SWdwQ5ZgvYrFO9kOrn08XouJ_KyCR9-n51cFMXX4s/256x256",
    condition: "field_tested",
    marketBasePrice: "14.20",
  },
];

async function main() {
  let seller = await db.query.usersTable.findFirst({
    where: eq(usersTable.steamId, DEMO_STEAM_ID),
  });

  if (!seller) {
    const [u] = await db
      .insert(usersTable)
      .values({
        steamId: DEMO_STEAM_ID,
        displayName: "YUDI_DemoSeller",
      })
      .returning();
    seller = u!;
    console.log("Created demo seller user id", seller.id);
  } else {
    console.log("Using existing demo seller user id", seller.id);
  }

  let inserted = 0;
  for (const row of DEMO_ITEMS) {
    const exists = await db.query.itemsTable.findFirst({
      where: eq(itemsTable.assetId, row.assetId),
    });
    if (exists) continue;

    await db.insert(itemsTable).values({
      assetId: row.assetId,
      steamItemId: row.steamItemId,
      ownerId: seller.id,
      marketHashName: row.marketHashName,
      iconUrl: row.iconUrl?.startsWith("http")
        ? row.iconUrl
        : row.iconUrl ?? null,
      condition: row.condition,
      marketBasePrice: row.marketBasePrice,
      listedPrice: row.marketBasePrice,
      status: "available",
    });
    inserted++;
  }

  console.log(`Seed complete. Inserted ${inserted} new items (skipped existing).`);
  process.exit(0);
}

main().catch((e) => {
  console.error(e);
  process.exit(1);
});
