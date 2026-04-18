import { db } from "@workspace/db";
import { priceAuditLogsTable } from "@workspace/db/schema";
import { logger } from "../../lib/logger.js";

export interface PriceInput {
  marketHashName: string;
  tradeType: "bot" | "p2p";
  marketBasePrice?: number;
  itemId?: number;
}

export interface PriceResult {
  marketHashName: string;
  tradeType: "bot" | "p2p";
  marketBasePrice: number;
  liquidityFee: number;
  liquidityFeePercent: number;
  spread: number;
  spreadPercent: number;
  finalPrice: number;
  priceSource: string;
  calculatedAt: Date;
}

const PRICING_CONFIG = {
  bot: {
    liquidityFeePercent: 0.03,
    spreadPercent: 0.05,
  },
  p2p: {
    liquidityFeePercent: 0.01,
    spreadPercent: 0.02,
  },
} as const;

const FALLBACK_BASE_PRICE = 1.0;

export class TransparentPricingService {
  /**
   * Same formula as calculate but does not write audit logs — safe for bulk listing responses.
   */
  preview(input: PriceInput): PriceResult {
    const basePrice = input.marketBasePrice ?? FALLBACK_BASE_PRICE;
    const priceSource = input.marketBasePrice ? "provided" : "fallback";
    const config = PRICING_CONFIG[input.tradeType];

    const liquidityFee = this.round(basePrice * config.liquidityFeePercent);
    const spread = this.round(basePrice * config.spreadPercent);
    const finalPrice = this.round(basePrice + liquidityFee + spread);

    return {
      marketHashName: input.marketHashName,
      tradeType: input.tradeType,
      marketBasePrice: basePrice,
      liquidityFee,
      liquidityFeePercent: config.liquidityFeePercent,
      spread,
      spreadPercent: config.spreadPercent,
      finalPrice,
      priceSource,
      calculatedAt: new Date(),
    };
  }

  async calculate(input: PriceInput): Promise<PriceResult> {
    const result = this.preview(input);
    await this.logCalculation(result, input.itemId);
    return result;
  }

  private async logCalculation(
    result: PriceResult,
    itemId?: number,
  ): Promise<void> {
    try {
      await db.insert(priceAuditLogsTable).values({
        ...(itemId ? { itemId } : {}),
        marketHashName: result.marketHashName,
        marketBasePrice: result.marketBasePrice.toFixed(2),
        liquidityFee: result.liquidityFee.toFixed(2),
        liquidityFeePercent: result.liquidityFeePercent.toFixed(4),
        spread: result.spread.toFixed(2),
        spreadPercent: result.spreadPercent.toFixed(4),
        finalPrice: result.finalPrice.toFixed(2),
        priceSource: result.priceSource,
        tradeType: result.tradeType,
        metadata: { calculatedAt: result.calculatedAt.toISOString() },
      });
    } catch (err) {
      logger.warn({ err }, "Failed to persist price audit log");
    }
  }

  private round(value: number): number {
    return Math.round(value * 100) / 100;
  }
}

export const pricingService = new TransparentPricingService();
