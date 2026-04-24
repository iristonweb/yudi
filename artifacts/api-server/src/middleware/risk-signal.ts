import type { NextFunction, Request, Response } from "express";
import { db } from "@workspace/db";
import { riskFlagsTable } from "@workspace/db/schema";

export async function captureRiskSignal(
  req: Request,
  _res: Response,
  next: NextFunction,
): Promise<void> {
  try {
    if (!req.user?.userId) {
      next();
      return;
    }
    const forwardedFor = req.headers["x-forwarded-for"];
    const ipAddress =
      typeof forwardedFor === "string" ? forwardedFor.split(",")[0]?.trim() : req.ip;
    const userAgent = req.headers["user-agent"] ?? "unknown";
    const route = `${req.method} ${req.path}`;

    // Lightweight signal logging for later rule tuning.
    await db.insert(riskFlagsTable).values({
      userId: req.user.userId,
      reasonCode: "SESSION_SIGNAL",
      severity: "low",
      status: "dismissed",
      signalValue: JSON.stringify({ ipAddress, userAgent, route }),
    });
  } catch {
    // Signal capture must never break request flow.
  }
  next();
}
