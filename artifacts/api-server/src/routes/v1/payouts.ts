import { Router } from "express";
import { db } from "@workspace/db";
import { payoutRequestsTable, usersTable } from "@workspace/db/schema";
import { desc, eq } from "drizzle-orm";
import { requireAuth } from "../../middleware/auth.js";
import { AppError, ValidationError } from "../../core/errors.js";
import { walletService } from "../../modules/wallet/wallet.service.js";
import { captureRiskSignal } from "../../middleware/risk-signal.js";
import { defaultRateLimit, strictRateLimit } from "../../middleware/rate-limit.js";
import { twoFactorService } from "../../modules/security/two-factor.service.js";
import { notificationService } from "../../modules/notifications/notification.service.js";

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
    const enforceCompliance =
      process.env.NODE_ENV !== "test" &&
      process.env.ENFORCE_CASHOUT_COMPLIANCE?.trim().toLowerCase() !== "false";
    const user = enforceCompliance
      ? await db.query.usersTable.findFirst({
          where: eq(usersTable.id, req.user!.userId),
        })
      : null;
    if (enforceCompliance) {
      if (!user) {
        throw new AppError("USER_NOT_FOUND", "User not found", 404);
      }
      if (user.kycStatus !== "verified") {
        throw new AppError(
          "KYC_REQUIRED",
          "KYC verification is required before cashout",
          403,
        );
      }
      if (!user.emailVerified) {
        throw new AppError(
          "EMAIL_NOT_VERIFIED",
          "Verify your email before creating payout requests",
          403,
        );
      }
      if (user.twoFactorEnabled) {
        const providedCode = typeof body.twoFactorCode === "string" ? body.twoFactorCode : "";
        if (!(await twoFactorService.verifyChallenge(user.id, providedCode))) {
          throw new AppError(
            "TWO_FACTOR_REQUIRED",
            "Valid 2FA code is required for payout",
            403,
          );
        }
      }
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

    await notificationService.notify({
      userId: req.user!.userId,
      title: "Cashout request created",
      message: `Payout #${created!.id} is queued for ${amount.toFixed(2)} USD.`,
    });
    await notificationService.notifyEmail({
      userId: req.user!.userId,
      to: user?.email ?? undefined,
      title: "Payout request queued",
      message: `Your payout request #${created!.id} has been queued for review.`,
    });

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
