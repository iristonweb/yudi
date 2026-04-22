import { Router } from "express";
import { db } from "@workspace/db";
import { itemsTable } from "@workspace/db/schema";
import { and, asc, count, desc, eq, sql } from "drizzle-orm";
import { pricingService } from "../../modules/pricing/transparent-calculator.service.js";
import { NotFoundError } from "../../core/errors.js";
import { makeContainsLikePattern } from "../../modules/items/search.js";
import { weaponCategoryFromHashName } from "../../modules/items/market-hash.js";

const router = Router();

type SortKey = "price_asc" | "price_desc" | "name_asc";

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
    const categoryRaw =
      typeof req.query.category === "string" ? req.query.category.trim() : "";
    const category =
      categoryRaw && categoryRaw.toLowerCase() !== "all" ? categoryRaw : "";

    const conditions = [eq(itemsTable.status, "available")];

    if (search) {
      conditions.push(
        sql`${itemsTable.marketHashName} ILIKE ${makeContainsLikePattern(search)} ESCAPE '\\'`,
      );
    }

    const whereClause =
      conditions.length === 1 ? conditions[0] : and(...conditions);

    const normalizedCategory = category.toLowerCase();
    const canUseSqlPagination = sort === "name_asc" && !normalizedCategory;

    let total = 0;
    let page: ReturnType<typeof mapItemRow>[] = [];

    if (canUseSqlPagination) {
      const [rows, totalResult] = await Promise.all([
        db.query.itemsTable.findMany({
          where: whereClause,
          orderBy: [asc(itemsTable.marketHashName)],
          limit,
          offset,
        }),
        db.select({ count: count() }).from(itemsTable).where(whereClause),
      ]);
      page = rows.map(mapItemRow);
      total = totalResult[0]?.count ?? 0;
    } else {
      const rows = await db.query.itemsTable.findMany({
        where: whereClause,
        orderBy: [desc(itemsTable.updatedAt)],
      });

      let mapped = rows.map(mapItemRow);

      if (normalizedCategory) {
        mapped = mapped.filter(
          (m) => m.weaponCategory.toLowerCase() === normalizedCategory,
        );
      }

      const sortFn = (a: (typeof mapped)[0], b: (typeof mapped)[0]) => {
        if (sort === "price_asc") return a.previewBotTotal - b.previewBotTotal;
        if (sort === "price_desc") return b.previewBotTotal - a.previewBotTotal;
        return a.marketHashName.localeCompare(b.marketHashName);
      };
      mapped.sort(sortFn);

      total = mapped.length;
      page = mapped.slice(offset, offset + limit);
    }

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
