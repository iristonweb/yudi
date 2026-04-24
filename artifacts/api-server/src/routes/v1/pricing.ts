import { Router } from "express";
import { pricingService } from "../../modules/pricing/transparent-calculator.service.js";
import { db } from "@workspace/db";
import { priceAuditLogsTable } from "@workspace/db/schema";
import { desc, eq, count } from "drizzle-orm";
import { defaultRateLimit, strictRateLimit } from "../../middleware/rate-limit.js";
import { requireAuth } from "../../middleware/auth.js";
import { ValidationError } from "../../core/errors.js";

const router = Router();

function parseCalculatePayload(raw: unknown): {
  marketHashName: string;
  tradeType: "bot" | "p2p";
  marketBasePrice?: number;
  itemId?: number;
} {
  if (!raw || typeof raw !== "object") {
    throw new ValidationError("Request body must be an object");
  }

  const input = raw as Record<string, unknown>;
  const marketHashName =
    typeof input.marketHashName === "string" ? input.marketHashName.trim() : "";
  if (!marketHashName) {
    throw new ValidationError("marketHashName is required");
  }

  const tradeType = input.tradeType;
  if (tradeType !== "bot" && tradeType !== "p2p") {
    throw new ValidationError("tradeType must be either 'bot' or 'p2p'");
  }

  let marketBasePrice: number | undefined;
  if (input.marketBasePrice !== undefined) {
    const parsed = Number(input.marketBasePrice);
    if (!Number.isFinite(parsed) || parsed <= 0) {
      throw new ValidationError("marketBasePrice must be a positive number");
    }
    marketBasePrice = parsed;
  }

  let itemId: number | undefined;
  if (input.itemId !== undefined) {
    const parsed = Number(input.itemId);
    if (!Number.isInteger(parsed) || parsed <= 0) {
      throw new ValidationError("itemId must be a positive integer");
    }
    itemId = parsed;
  }

  return { marketHashName, tradeType, marketBasePrice, itemId };
}

function parsePositiveInt(raw: unknown, fallback: number): number {
  const parsed = raw === undefined ? fallback : parseInt(String(raw), 10);
  if (!Number.isInteger(parsed) || parsed < 0) {
    throw new ValidationError("Pagination parameters must be non-negative integers");
  }
  return parsed;
}

router.post("/calculate", requireAuth, strictRateLimit, async (req, res, next) => {
  try {
    const { marketHashName, tradeType, marketBasePrice, itemId } =
      parseCalculatePayload(req.body);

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

router.get("/audit-logs", requireAuth, defaultRateLimit, async (req, res, next) => {
  try {
    const limit = Math.min(parsePositiveInt(req.query.limit, 20), 100);
    const offset = parsePositiveInt(req.query.offset, 0);
    const itemId = req.query.itemId ? parsePositiveInt(req.query.itemId, 0) : undefined;
    if (itemId !== undefined && itemId <= 0) {
      throw new ValidationError("itemId must be a positive integer");
    }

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
