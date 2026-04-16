import { Router } from "express";
import { pricingService } from "../../modules/pricing/transparent-calculator.service";
import { db } from "@workspace/db";
import { priceAuditLogsTable } from "@workspace/db/schema";
import { desc, eq, count } from "drizzle-orm";
import { requireAuth } from "../../middleware/auth";
import { defaultRateLimit } from "../../middleware/rate-limit";

const router = Router();

router.post("/calculate", requireAuth, defaultRateLimit, async (req, res, next) => {
  try {
    const { marketHashName, tradeType, marketBasePrice, itemId } = req.body as {
      marketHashName: string;
      tradeType: "bot" | "p2p";
      marketBasePrice?: number;
      itemId?: number;
    };

    const result = await pricingService.calculate({
      marketHashName,
      tradeType,
      marketBasePrice,
      itemId,
    });

    res.json({
      marketHashName: result.marketHashName,
      tradeType: result.tradeType,
      marketBasePrice: result.marketBasePrice,
      liquidityFee: result.liquidityFee,
      liquidityFeePercent: result.liquidityFeePercent,
      spread: result.spread,
      spreadPercent: result.spreadPercent,
      finalPrice: result.finalPrice,
      priceSource: result.priceSource,
      calculatedAt: result.calculatedAt.toISOString(),
    });
  } catch (err) {
    next(err);
  }
});

router.get("/audit-logs", requireAuth, async (req, res, next) => {
  try {
    const limit = Math.min(parseInt(String(req.query.limit ?? "20"), 10), 100);
    const offset = parseInt(String(req.query.offset ?? "0"), 10);
    const itemId = req.query.itemId
      ? parseInt(String(req.query.itemId), 10)
      : undefined;

    const where = itemId
      ? eq(priceAuditLogsTable.itemId, itemId)
      : undefined;

    const [logs, totalResult] = await Promise.all([
      db.query.priceAuditLogsTable.findMany({
        where,
        orderBy: [desc(priceAuditLogsTable.calculatedAt)],
        limit,
        offset,
      }),
      db
        .select({ count: count() })
        .from(priceAuditLogsTable)
        .where(where),
    ]);

    res.json({
      logs: logs.map((l) => ({
        id: l.id,
        itemId: l.itemId,
        marketHashName: l.marketHashName,
        marketBasePrice: parseFloat(l.marketBasePrice),
        liquidityFee: parseFloat(l.liquidityFee),
        liquidityFeePercent: parseFloat(l.liquidityFeePercent),
        spread: parseFloat(l.spread),
        spreadPercent: parseFloat(l.spreadPercent),
        finalPrice: parseFloat(l.finalPrice),
        tradeType: l.tradeType,
        calculatedAt: l.calculatedAt.toISOString(),
      })),
      total: totalResult[0]?.count ?? 0,
    });
  } catch (err) {
    next(err);
  }
});

export default router;
