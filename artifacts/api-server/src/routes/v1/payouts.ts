import { Router } from "express";
import { db } from "@workspace/db";
import { payoutRequestsTable } from "@workspace/db/schema";
import { desc, eq } from "drizzle-orm";
import { requireAuth } from "../../middleware/auth.js";
import { ValidationError } from "../../core/errors.js";
import { walletService } from "../../modules/wallet/wallet.service.js";
import { captureRiskSignal } from "../../middleware/risk-signal.js";
import { defaultRateLimit, strictRateLimit } from "../../middleware/rate-limit.js";

const router = Router();

router.get("/", requireAuth, defaultRateLimit, async (req, res, next) => {
  try {
    const payouts = await db.query.payoutRequestsTable.findMany({
      where: eq(payoutRequestsTable.userId, req.user!.userId),
      orderBy: [desc(payoutRequestsTable.createdAt)],
      limit: 100,
    });
    res.json({
      payouts: payouts.map((p) => ({
        id: p.id,
        method: p.method,
        status: p.status,
        amount: parseFloat(p.amount),
        destinationMasked: p.destinationMasked,
        providerRef: p.providerRef,
        riskNote: p.riskNote,
        createdAt: p.createdAt.toISOString(),
      })),
    });
  } catch (err) {
    next(err);
  }
});

router.post("/", requireAuth, strictRateLimit, captureRiskSignal, async (req, res, next) => {
  try {
    const body = req.body as Record<string, unknown>;
    const method = body.method;
    const amount = Number(body.amount ?? 0);
    const destinationMasked =
      typeof body.destinationMasked === "string" ? body.destinationMasked.trim() : "";

    if (method !== "card" && method !== "crypto") {
      throw new ValidationError("method must be card or crypto");
    }
    if (!Number.isFinite(amount) || amount <= 0) {
      throw new ValidationError("amount must be a positive number");
    }
    if (!destinationMasked) {
      throw new ValidationError("destinationMasked is required");
    }

    await walletService.debitAvailable({
      userId: req.user!.userId,
      amount,
      kind: "withdrawal",
      referenceId: `payout-debit-${req.user!.userId}-${Date.now()}`,
      metadata: "payout request hold debit",
    });

    const [created] = await db
      .insert(payoutRequestsTable)
      .values({
        userId: req.user!.userId,
        method,
        status: "queued",
        amount: amount.toFixed(2),
        destinationMasked,
      })
      .returning();

    res.status(201).json({
      id: created!.id,
      method: created!.method,
      status: created!.status,
      amount: parseFloat(created!.amount),
      destinationMasked: created!.destinationMasked,
      createdAt: created!.createdAt.toISOString(),
    });
  } catch (err) {
    next(err);
  }
});

export default router;
