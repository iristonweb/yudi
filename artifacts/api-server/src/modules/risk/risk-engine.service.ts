import { db } from "@workspace/db";
import { riskFlagsTable, usersTable } from "@workspace/db/schema";
import { and, desc, eq, gte, count, sql } from "drizzle-orm";

interface TradeRiskInput {
  userId: number;
  tradeId: number;
  amount: number;
}

export class RiskEngineService {
  async evaluateTrade(input: TradeRiskInput): Promise<{
    allowed: boolean;
    severity: "low" | "medium" | "high" | "critical";
    reasonCode?: string;
  }> {
    const oneHourAgo = new Date(Date.now() - 60 * 60 * 1000);
    const [tradeVelocity] = await db
      .select({ count: count() })
      .from(riskFlagsTable)
      .where(
        and(
          eq(riskFlagsTable.userId, input.userId),
          gte(riskFlagsTable.createdAt, oneHourAgo),
          eq(riskFlagsTable.status, "open"),
          sql`${riskFlagsTable.reasonCode} <> 'SESSION_SIGNAL'`,
        ),
      );

    const user = await db.query.usersTable.findFirst({
      where: eq(usersTable.id, input.userId),
    });

    if (!user) {
      return { allowed: false, severity: "critical", reasonCode: "USER_NOT_FOUND" };
    }

    if (!user.isActive) {
      await this.flag({
        userId: input.userId,
        tradeId: input.tradeId,
        reasonCode: "ACCOUNT_INACTIVE",
        severity: "critical",
        signalValue: "is_active=false",
      });
      return { allowed: false, severity: "critical", reasonCode: "ACCOUNT_INACTIVE" };
    }

    if (input.amount >= 5000 || (tradeVelocity?.count ?? 0) >= 10) {
      await this.flag({
        userId: input.userId,
        tradeId: input.tradeId,
        reasonCode: "HIGH_VALUE_OR_VELOCITY",
        severity: "high",
        signalValue: JSON.stringify({
          amount: input.amount,
          velocity: tradeVelocity?.count ?? 0,
        }),
      });
      return { allowed: false, severity: "high", reasonCode: "HIGH_VALUE_OR_VELOCITY" };
    }

    if (user.kycStatus !== "verified" && input.amount >= 1000) {
      await this.flag({
        userId: input.userId,
        tradeId: input.tradeId,
        reasonCode: "KYC_REQUIRED",
        severity: "medium",
        signalValue: `kyc_status=${user.kycStatus}`,
      });
      return { allowed: false, severity: "medium", reasonCode: "KYC_REQUIRED" };
    }

    return { allowed: true, severity: "low" };
  }

  async flag(input: {
    userId: number;
    tradeId?: number;
    reasonCode: string;
    severity: "low" | "medium" | "high" | "critical";
    signalValue?: string;
  }) {
    const [flag] = await db
      .insert(riskFlagsTable)
      .values({
        userId: input.userId,
        tradeId: input.tradeId,
        reasonCode: input.reasonCode,
        severity: input.severity,
        status: "open",
        signalValue: input.signalValue,
      })
      .returning();
    return flag;
  }

  async listOpen(limit = 50) {
    return db.query.riskFlagsTable.findMany({
      where: eq(riskFlagsTable.status, "open"),
      orderBy: [desc(riskFlagsTable.createdAt)],
      limit: Math.min(Math.max(limit, 1), 100),
    });
  }

  async resolve(flagId: number, note: string) {
    const [updated] = await db
      .update(riskFlagsTable)
      .set({
        status: "resolved",
        signalValue: sql`coalesce(${riskFlagsTable.signalValue}, '') || ${`; note=${note}`}`,
        resolvedAt: new Date(),
      })
      .where(eq(riskFlagsTable.id, flagId))
      .returning();
    return updated ?? null;
  }
}

export const riskEngineService = new RiskEngineService();
