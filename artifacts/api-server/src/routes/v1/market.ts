import { Router } from "express";
import { and, desc, eq, gte, sql } from "drizzle-orm";
import { db } from "@workspace/db";
import { itemsTable, tradesTable } from "@workspace/db/schema";
import { defaultRateLimit } from "../../middleware/rate-limit.js";

const router = Router();

/**
 * Public feed of the latest completed trades, shown on the landing page
 * ("Последние сделки"). Never exposes user identities — only the item
 * (name / condition / icon / flags) and the trade price + time.
 */
router.get("/recent-trades", defaultRateLimit, async (_req, res, next) => {
  try {
    const dayAgo = new Date(Date.now() - 24 * 60 * 60 * 1000);
    const [rows, trades24h] = await Promise.all([
      db
        .select({
          id: tradesTable.id,
          marketHashName: itemsTable.marketHashName,
          condition: itemsTable.condition,
          iconUrl: itemsTable.iconUrl,
          rarity: itemsTable.rarity,
          isStatTrak: itemsTable.isStatTrak,
          isSouvenir: itemsTable.isSouvenir,
          totalPrice: tradesTable.totalPrice,
          completedAt: tradesTable.completedAt,
        })
        .from(tradesTable)
        .innerJoin(itemsTable, eq(tradesTable.itemId, itemsTable.id))
        .where(eq(tradesTable.status, "completed"))
        .orderBy(desc(tradesTable.completedAt))
        .limit(14),
      db
        .select({ count: sql<number>`cast(count(*) as int)` })
        .from(tradesTable)
        .where(
          and(eq(tradesTable.status, "completed"), gte(tradesTable.completedAt, dayAgo)),
        ),
    ]);

    res.json({
      trades: rows.map((row) => ({
        id: row.id,
        marketHashName: row.marketHashName,
        condition: row.condition,
        iconUrl: row.iconUrl,
        rarity: row.rarity,
        isStatTrak: row.isStatTrak,
        isSouvenir: row.isSouvenir,
        totalPrice: row.totalPrice ? parseFloat(row.totalPrice) : null,
        completedAt: row.completedAt?.toISOString() ?? null,
      })),
      stats: {
        trades24h: trades24h[0]?.count ?? 0,
      },
    });
  } catch (err) {
    next(err);
  }
});

export default router;
