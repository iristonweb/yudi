import { Router } from "express";
import { db } from "@workspace/db";
import { itemsTable } from "@workspace/db/schema";
import { and, eq, ilike } from "drizzle-orm";
import { pricingService } from "../../modules/pricing/transparent-calculator.service.js";
import { NotFoundError } from "../../core/errors.js";

const router = Router();

type SortKey = "price_asc" | "price_desc" | "name_asc";

function weaponCategoryFromHashName(marketHashName: string): string {
  const base = marketHashName.split("|")[0]?.trim().toLowerCase() ?? "";
  if (/^(ak-47|m4a4|m4a1|galil|famas|aug|sg[- ]?553)/.test(base))
    return "Rifle";
  if (/^(awp|ssg[- ]?08|scar-20|g3sg1)/.test(base)) return "Sniper Rifle";
  if (
    /^(glock|usp|p250|desert|tec-9|cz75|five-seven|dual|p2000|r8)/.test(base)
  )
    return "Pistol";
  return "Other";
}

function mapItemRow(
  item: typeof itemsTable.$inferSelect,
): {
  id: number;
  marketHashName: string;
  iconUrl: string | null;
  inspectUrl: string | null;
  condition: string | null;
  float: number | null;
  rarity: string | null;
  isStatTrak: boolean;
  isSouvenir: boolean;
  status: string;
  listedPrice: number | null;
  marketBasePrice: number | null;
  weaponCategory: string;
  previewBotTotal: number;
  previewP2pTotal: number;
} {
  const baseRaw = item.marketBasePrice ?? item.listedPrice;
  const basePrice = baseRaw ? parseFloat(baseRaw) : 1.0;
  const bot = pricingService.preview({
    marketHashName: item.marketHashName,
    tradeType: "bot",
    marketBasePrice: basePrice,
    itemId: item.id,
  });
  const p2p = pricingService.preview({
    marketHashName: item.marketHashName,
    tradeType: "p2p",
    marketBasePrice: basePrice,
    itemId: item.id,
  });

  return {
    id: item.id,
    marketHashName: item.marketHashName,
    iconUrl: item.iconUrl,
    inspectUrl: item.inspectUrl,
    condition: item.condition,
    float: item.float ? parseFloat(item.float) : null,
    rarity: item.rarity,
    isStatTrak: item.isStatTrak,
    isSouvenir: item.isSouvenir,
    status: item.status,
    listedPrice: item.listedPrice ? parseFloat(item.listedPrice) : null,
    marketBasePrice: item.marketBasePrice ? parseFloat(item.marketBasePrice) : null,
    weaponCategory: weaponCategoryFromHashName(item.marketHashName),
    previewBotTotal: bot.finalPrice,
    previewP2pTotal: p2p.finalPrice,
  };
}

router.get("/", async (req, res, next) => {
  try {
    const limit = Math.min(parseInt(String(req.query.limit ?? "24"), 10), 100);
    const offset = parseInt(String(req.query.offset ?? "0"), 10);
    const search =
      typeof req.query.search === "string" ? req.query.search.trim() : "";
    const sort = (req.query.sort as SortKey) ?? "price_asc";
    const category =
      typeof req.query.category === "string" && req.query.category !== "all"
        ? req.query.category
        : "";

    const conditions = [eq(itemsTable.status, "available")];

    if (search) {
      conditions.push(ilike(itemsTable.marketHashName, `%${search}%`));
    }

    const whereClause =
      conditions.length === 1 ? conditions[0] : and(...conditions);

    const rows = await db.query.itemsTable.findMany({
      where: whereClause,
      limit: 500,
      offset: 0,
    });

    let mapped = rows.map(mapItemRow);

    if (category) {
      mapped = mapped.filter((m) => m.weaponCategory === category);
    }

    const sortFn = (a: (typeof mapped)[0], b: (typeof mapped)[0]) => {
      if (sort === "price_asc")
        return a.previewBotTotal - b.previewBotTotal;
      if (sort === "price_desc")
        return b.previewBotTotal - a.previewBotTotal;
      return a.marketHashName.localeCompare(b.marketHashName);
    };
    mapped.sort(sortFn);

    const total = mapped.length;
    const page = mapped.slice(offset, offset + limit);

    res.json({
      items: page,
      total,
    });
  } catch (err) {
    next(err);
  }
});

router.get("/:itemId", async (req, res, next) => {
  try {
    const itemId = parseInt(String(req.params.itemId), 10);
    if (Number.isNaN(itemId)) {
      throw new NotFoundError("Item", itemId);
    }

    const item = await db.query.itemsTable.findFirst({
      where: and(eq(itemsTable.id, itemId), eq(itemsTable.status, "available")),
    });

    if (!item) {
      throw new NotFoundError("Item", itemId);
    }

    res.json(mapItemRow(item));
  } catch (err) {
    next(err);
  }
});

export default router;
