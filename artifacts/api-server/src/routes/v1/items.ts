import { Router } from "express";
import { db } from "@workspace/db";
import { itemsTable, skinCatalogTable } from "@workspace/db/schema";
import { and, asc, count, desc, eq, inArray, sql } from "drizzle-orm";
import { pricingService } from "../../modules/pricing/transparent-calculator.service.js";
import { NotFoundError, ValidationError } from "../../core/errors.js";
import { makeContainsLikePattern } from "../../modules/items/search.js";
import { weaponCategoryFromHashName } from "../../modules/items/market-hash.js";
import { requireAuth } from "../../middleware/auth.js";
import { platformAccountService } from "../../modules/wallet/platform-account.service.js";
import { steamCatalogSyncService } from "../../modules/catalog/steam-catalog-sync.service.js";
import { defaultRateLimit, strictRateLimit } from "../../middleware/rate-limit.js";

const router = Router();

type SortKey = "price_asc" | "price_desc" | "name_asc" | "newest";

function normalizeCategoryValue(value: string): string {
  return value
    .trim()
    .toLowerCase()
    .replace(/[_-]+/g, " ")
    .replace(/\s+/g, " ");
}

function mapItemRow(
  item: typeof itemsTable.$inferSelect,
  catalogByHash: ReadonlyMap<string, typeof skinCatalogTable.$inferSelect>,
  platformUserId: number,
): {
  id: number;
  ownerId: number;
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
  patternIndex: number | null;
  stickers: string[];
  weaponCategory: string;
  previewBotTotal: number;
  previewP2pTotal: number;
  sellerType: "bot" | "user";
} {
  const baseRaw = item.marketBasePrice ?? item.listedPrice;
  const catalog = catalogByHash.get(item.marketHashName);
  const catalogMarketPrice = catalog?.marketPrice ? parseFloat(catalog.marketPrice) : null;
  const basePrice = baseRaw ? parseFloat(baseRaw) : (catalogMarketPrice ?? 1.0);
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
    ownerId: item.ownerId,
    marketHashName: item.marketHashName,
    iconUrl: item.iconUrl,
    inspectUrl: item.inspectUrl,
    condition: item.condition,
    float: item.float ? parseFloat(item.float) : null,
    rarity: item.rarity ?? catalog?.rarity ?? null,
    isStatTrak: item.isStatTrak,
    isSouvenir: item.isSouvenir,
    status: item.status,
    listedPrice: item.listedPrice ? parseFloat(item.listedPrice) : null,
    marketBasePrice: item.marketBasePrice
      ? parseFloat(item.marketBasePrice)
      : catalogMarketPrice,
    patternIndex: item.patternIndex,
    stickers: Array.isArray(item.stickers)
      ? item.stickers.map((v) => String(v))
      : [],
    weaponCategory:
      catalog?.weaponCategory ?? weaponCategoryFromHashName(item.marketHashName),
    previewBotTotal: bot.finalPrice,
    previewP2pTotal: p2p.finalPrice,
    sellerType: item.ownerId === platformUserId ? "bot" : "user",
  };
}

async function mapRowsWithCatalog(rows: Array<typeof itemsTable.$inferSelect>) {
  // Items owned by the SYSTEM account sell via the instant BOT lane
  // (Iteration B liquidity pool); everything else is a user P2P listing.
  const platformUserId = await platformAccountService.getPlatformUserId();
  const names = Array.from(new Set(rows.map((row) => row.marketHashName)));
  const catalogRows =
    names.length === 0
      ? []
      : await db.query.skinCatalogTable.findMany({
          where: inArray(skinCatalogTable.marketHashName, names),
          limit: names.length,
        });
  const catalogByHash = new Map(catalogRows.map((entry) => [entry.marketHashName, entry]));
  return rows.map((row) => mapItemRow(row, catalogByHash, platformUserId));
}

router.get("/", defaultRateLimit, async (req, res, next) => {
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
    const floatMin = Number(req.query.floatMin ?? Number.NaN);
    const floatMax = Number(req.query.floatMax ?? Number.NaN);
    const patternIndex = Number(req.query.patternIndex ?? Number.NaN);
    const sticker = typeof req.query.sticker === "string" ? req.query.sticker.trim() : "";
    const rarity = typeof req.query.rarity === "string" ? req.query.rarity.trim() : "";
    const priceMin = Number(req.query.priceMin ?? Number.NaN);
    const priceMax = Number(req.query.priceMax ?? Number.NaN);

    const conditions = [eq(itemsTable.status, "available")];

    if (search) {
      conditions.push(
        sql`${itemsTable.marketHashName} ILIKE ${makeContainsLikePattern(search)} ESCAPE '\\'`,
      );
    }

    const whereClause =
      conditions.length === 1 ? conditions[0] : and(...conditions);

    const normalizedCategory = normalizeCategoryValue(category);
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
      page = await mapRowsWithCatalog(rows);
      total = totalResult[0]?.count ?? 0;
    } else {
      const rows = await db.query.itemsTable.findMany({
        where: whereClause,
        orderBy: [desc(itemsTable.updatedAt)],
      });

      let mapped = await mapRowsWithCatalog(rows);

      if (normalizedCategory) {
        mapped = mapped.filter(
          (m) => normalizeCategoryValue(m.weaponCategory) === normalizedCategory,
        );
      }
      if (!Number.isNaN(floatMin)) {
        mapped = mapped.filter((m) => m.float !== null && m.float >= floatMin);
      }
      if (!Number.isNaN(floatMax)) {
        mapped = mapped.filter((m) => m.float !== null && m.float <= floatMax);
      }
      if (!Number.isNaN(patternIndex)) {
        mapped = mapped.filter((m) => m.patternIndex === patternIndex);
      }
      if (sticker) {
        const lowered = sticker.toLowerCase();
        mapped = mapped.filter((m) =>
          m.stickers.some((v) => String(v).toLowerCase().includes(lowered)),
        );
      }
      if (rarity) {
        const rarityLower = rarity.toLowerCase();
        mapped = mapped.filter((m) => (m.rarity ?? "").toLowerCase().includes(rarityLower));
      }
      if (!Number.isNaN(priceMin)) {
        mapped = mapped.filter((m) => m.previewBotTotal >= priceMin);
      }
      if (!Number.isNaN(priceMax)) {
        mapped = mapped.filter((m) => m.previewBotTotal <= priceMax);
      }

      const sortFn = (a: (typeof mapped)[0], b: (typeof mapped)[0]) => {
        if (sort === "price_asc") return a.previewBotTotal - b.previewBotTotal;
        if (sort === "price_desc") return b.previewBotTotal - a.previewBotTotal;
        if (sort === "newest") return b.id - a.id;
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

router.get("/seller/my-listings", requireAuth, defaultRateLimit, async (req, res, next) => {
  try {
    const ownerId = req.user!.userId;
    const rows = await db.query.itemsTable.findMany({
      where: eq(itemsTable.ownerId, ownerId),
      orderBy: [desc(itemsTable.updatedAt)],
      limit: 500,
    });

    const mapped = await mapRowsWithCatalog(rows);
    res.json({
      items: mapped,
      summary: {
        total: mapped.length,
        active: mapped.filter((i) => i.status === "available" && i.listedPrice).length,
      },
    });
  } catch (err) {
    next(err);
  }
});

router.post("/seller/listings", requireAuth, strictRateLimit, async (req, res, next) => {
  try {
    const body = req.body as Record<string, unknown>;
    const itemId = Number(body.itemId);
    const listedPrice = Number(body.listedPrice);

    if (!Number.isInteger(itemId) || itemId <= 0) {
      throw new ValidationError("itemId must be a positive integer");
    }
    if (!Number.isFinite(listedPrice) || listedPrice <= 0) {
      throw new ValidationError("listedPrice must be a positive number");
    }

    const [updated] = await db
      .update(itemsTable)
      .set({
        listedPrice: listedPrice.toFixed(2),
        status: "available",
        updatedAt: new Date(),
      })
      .where(and(eq(itemsTable.id, itemId), eq(itemsTable.ownerId, req.user!.userId)))
      .returning();

    if (!updated) throw new NotFoundError("Item", itemId);
    const [mapped] = await mapRowsWithCatalog([updated]);
    res.status(201).json(mapped);
  } catch (err) {
    next(err);
  }
});

router.patch("/seller/listings/:itemId", requireAuth, strictRateLimit, async (req, res, next) => {
  try {
    const itemId = parseInt(String(req.params.itemId), 10);
    if (!Number.isInteger(itemId) || itemId <= 0) {
      throw new ValidationError("itemId must be a positive integer");
    }
    const body = req.body as Record<string, unknown>;
    const updates: Partial<typeof itemsTable.$inferInsert> = {
      updatedAt: new Date(),
    };

    if (body.listedPrice !== undefined) {
      const listedPrice = Number(body.listedPrice);
      if (!Number.isFinite(listedPrice) || listedPrice <= 0) {
        throw new ValidationError("listedPrice must be a positive number");
      }
      updates.listedPrice = listedPrice.toFixed(2);
    }
    if (body.patternIndex !== undefined) {
      const parsed = Number(body.patternIndex);
      if (!Number.isInteger(parsed) || parsed < 0) {
        throw new ValidationError("patternIndex must be a non-negative integer");
      }
      updates.patternIndex = parsed;
    }
    if (body.stickers !== undefined) {
      if (!Array.isArray(body.stickers)) {
        throw new ValidationError("stickers must be an array of strings");
      }
      updates.stickers = body.stickers.map((s) => String(s));
    }

    const [updated] = await db
      .update(itemsTable)
      .set(updates)
      .where(and(eq(itemsTable.id, itemId), eq(itemsTable.ownerId, req.user!.userId)))
      .returning();

    if (!updated) throw new NotFoundError("Item", itemId);
    const [mapped] = await mapRowsWithCatalog([updated]);
    res.json(mapped);
  } catch (err) {
    next(err);
  }
});

router.post("/seller/listings/:itemId/delist", requireAuth, strictRateLimit, async (req, res, next) => {
  try {
    const itemId = parseInt(String(req.params.itemId), 10);
    if (!Number.isInteger(itemId) || itemId <= 0) {
      throw new ValidationError("itemId must be a positive integer");
    }
    const [updated] = await db
      .update(itemsTable)
      .set({
        listedPrice: null,
        status: "reserved",
        updatedAt: new Date(),
      })
      .where(and(eq(itemsTable.id, itemId), eq(itemsTable.ownerId, req.user!.userId)))
      .returning();
    if (!updated) throw new NotFoundError("Item", itemId);
    const [mapped] = await mapRowsWithCatalog([updated]);
    res.json(mapped);
  } catch (err) {
    next(err);
  }
});

router.get("/catalog", defaultRateLimit, async (req, res, next) => {
  try {
    const limit = Number(req.query.limit ?? 100);
    const offset = Number(req.query.offset ?? 0);
    const search = typeof req.query.search === "string" ? req.query.search : "";
    const category = typeof req.query.category === "string" ? req.query.category : "";
    const rarity = typeof req.query.rarity === "string" ? req.query.rarity : "";
    const sortRaw = typeof req.query.sort === "string" ? req.query.sort : "name_asc";
    if (!Number.isInteger(limit) || limit <= 0) {
      throw new ValidationError("limit must be a positive integer");
    }
    if (!Number.isInteger(offset) || offset < 0) {
      throw new ValidationError("offset must be a non-negative integer");
    }
    const sort =
      sortRaw === "price_asc" || sortRaw === "price_desc" || sortRaw === "name_asc"
        ? sortRaw
        : "name_asc";
    if (sortRaw !== sort) {
      throw new ValidationError("sort must be one of: name_asc, price_asc, price_desc");
    }

    const data = await steamCatalogSyncService.listCatalog({
      limit,
      offset,
      search,
      category,
      rarity,
      sort,
    });
    res.json(data);
  } catch (err) {
    next(err);
  }
});

router.get("/:itemId", defaultRateLimit, async (req, res, next) => {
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

    const [mapped] = await mapRowsWithCatalog([item]);
    res.json(mapped);
  } catch (err) {
    next(err);
  }
});

export default router;
