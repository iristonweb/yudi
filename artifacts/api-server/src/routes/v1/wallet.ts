import { Router } from "express";
import { db } from "@workspace/db";
import { walletAccountsTable, walletLedgerEntriesTable } from "@workspace/db/schema";
import { desc, eq } from "drizzle-orm";
import { requireAuth } from "../../middleware/auth.js";
import { ForbiddenError, ValidationError } from "../../core/errors.js";
import { walletService } from "../../modules/wallet/wallet.service.js";
import { defaultRateLimit, strictRateLimit } from "../../middleware/rate-limit.js";
import { notificationService } from "../../modules/notifications/notification.service.js";

const depositIntents = new Map<
  string,
  {
    userId: number;
    amount: number;
    method: "card" | "paypal" | "crypto";
    createdAt: number;
    status: "created" | "confirmed";
  }
>();
const DEPOSIT_INTENT_TTL_MS = 30 * 60_000;

/**
 * Simulated deposit rails (intent/confirm/mock) are disabled in production
 * unless explicitly re-enabled via ENABLE_MOCK_DEPOSITS=true. Real payment
 * providers are not integrated yet (see docs/competitive-gap-roadmap.md,
 * Iteration C) and an unguarded self-confirmed deposit would mint balance.
 */
function mockDepositsEnabled(): boolean {
  if (process.env.NODE_ENV !== "production") return true;
  return process.env.ENABLE_MOCK_DEPOSITS?.trim().toLowerCase() === "true";
}

function pruneExpiredDepositIntents(): void {
  const now = Date.now();
  for (const [intentId, intent] of depositIntents.entries()) {
    if (intent.createdAt + DEPOSIT_INTENT_TTL_MS < now) {
      depositIntents.delete(intentId);
    }
  }
}

const router = Router();

router.get("/balance", requireAuth, defaultRateLimit, async (req, res, next) => {
  try {
    const currency = String(req.query.currency ?? "USD");
    if (!["USD", "USDT", "BTC"].includes(currency)) {
      throw new ValidationError("currency must be one of USD, USDT, BTC");
    }
    const snapshot = await walletService.getSnapshot(
      req.user!.userId,
      currency as "USD" | "USDT" | "BTC",
    );
    res.json(snapshot);
  } catch (err) {
    next(err);
  }
});

router.get("/ledger", requireAuth, defaultRateLimit, async (req, res, next) => {
  try {
    const account = await walletService.ensureMainAccount(req.user!.userId, "USD");
    const limit = Math.min(
      Math.max(parseInt(String(req.query.limit ?? "50"), 10) || 50, 1),
      100,
    );
    const entries = await db.query.walletLedgerEntriesTable.findMany({
      where: eq(walletLedgerEntriesTable.accountId, account.id),
      orderBy: [desc(walletLedgerEntriesTable.createdAt)],
      limit,
    });
    res.json({
      accountId: account.id,
      entries: entries.map((e) => ({
        id: e.id,
        direction: e.direction,
        kind: e.kind,
        amount: parseFloat(e.amount),
        referenceId: e.referenceId,
        tradeId: e.tradeId,
        withdrawalId: e.withdrawalId,
        metadata: e.metadata,
        createdAt: e.createdAt.toISOString(),
      })),
    });
  } catch (err) {
    next(err);
  }
});

router.post("/deposit/mock", requireAuth, strictRateLimit, async (req, res, next) => {
  try {
    if (
      process.env.NODE_ENV === "production" &&
      process.env.ENABLE_MOCK_DEPOSITS?.trim().toLowerCase() !== "true"
    ) {
      throw new ForbiddenError("Mock deposits are disabled in production");
    }
    const amount = Number((req.body as Record<string, unknown>)?.amount ?? 0);
    if (!Number.isFinite(amount) || amount <= 0) {
      throw new ValidationError("amount must be a positive number");
    }
    await walletService.creditAvailable({
      userId: req.user!.userId,
      amount,
      kind: "deposit",
      referenceId: `mock-deposit-${req.user!.userId}-${Date.now()}`,
      metadata: "mock deposit endpoint",
    });
    await notificationService.notify({
      userId: req.user!.userId,
      title: "Balance topped up",
      message: `Mock deposit of ${amount.toFixed(2)} USD credited.`,
    });
    const snapshot = await walletService.getSnapshot(req.user!.userId);
    res.status(201).json(snapshot);
  } catch (err) {
    next(err);
  }
});

router.post("/deposit/intent", requireAuth, strictRateLimit, async (req, res, next) => {
  try {
    if (!mockDepositsEnabled()) {
      throw new ForbiddenError(
        "Deposits are temporarily unavailable while the payment provider integration is in progress",
      );
    }
    pruneExpiredDepositIntents();
    const body = req.body as Record<string, unknown>;
    const amount = Number(body.amount ?? 0);
    const method = body.method;
    if (!Number.isFinite(amount) || amount <= 0) {
      throw new ValidationError("amount must be a positive number");
    }
    if (method !== "card" && method !== "paypal" && method !== "crypto") {
      throw new ValidationError("method must be card, paypal, or crypto");
    }
    const intentId = `dep_${req.user!.userId}_${Date.now()}`;
    depositIntents.set(intentId, {
      userId: req.user!.userId,
      amount,
      method,
      createdAt: Date.now(),
      status: "created",
    });
    res.status(201).json({
      intentId,
      method,
      amount,
      status: "created",
      checkoutUrl: `/wallet/checkout/${intentId}`,
    });
  } catch (err) {
    next(err);
  }
});

router.post("/deposit/confirm", requireAuth, strictRateLimit, async (req, res, next) => {
  try {
    if (!mockDepositsEnabled()) {
      throw new ForbiddenError(
        "Deposits are temporarily unavailable while the payment provider integration is in progress",
      );
    }
    pruneExpiredDepositIntents();
    const body = req.body as Record<string, unknown>;
    const intentId = typeof body.intentId === "string" ? body.intentId.trim() : "";
    const providerReference =
      typeof body.providerReference === "string" ? body.providerReference.trim() : "";
    if (!intentId) {
      throw new ValidationError("intentId is required");
    }
    const intent = depositIntents.get(intentId);
    if (!intent || intent.userId !== req.user!.userId) {
      throw new ValidationError("deposit intent not found");
    }
    if (intent.createdAt + DEPOSIT_INTENT_TTL_MS < Date.now()) {
      depositIntents.delete(intentId);
      throw new ValidationError("deposit intent expired");
    }
    if (intent.status === "confirmed") {
      throw new ValidationError("deposit intent already confirmed");
    }
    intent.status = "confirmed";
    await walletService.creditAvailable({
      userId: req.user!.userId,
      amount: intent.amount,
      kind: "deposit",
      referenceId: providerReference || intentId,
      metadata: `deposit confirmed via ${intent.method}`,
    });
    await notificationService.notify({
      userId: req.user!.userId,
      title: "Deposit confirmed",
      message: `${intent.amount.toFixed(2)} USD credited via ${intent.method}.`,
    });
    const snapshot = await walletService.getSnapshot(req.user!.userId);
    res.status(201).json({
      ...snapshot,
      depositIntentId: intentId,
      method: intent.method,
    });
  } catch (err) {
    next(err);
  }
});

router.get("/accounts", requireAuth, defaultRateLimit, async (req, res, next) => {
  try {
    const accounts = await db.query.walletAccountsTable.findMany({
      where: eq(walletAccountsTable.userId, req.user!.userId),
      orderBy: [desc(walletAccountsTable.createdAt)],
    });
    res.json({
      accounts: accounts.map((a) => ({
        id: a.id,
        accountType: a.accountType,
        currency: a.currency,
        availableBalance: parseFloat(a.availableBalance),
        holdBalance: parseFloat(a.holdBalance),
        updatedReason: a.updatedReason,
      })),
    });
  } catch (err) {
    next(err);
  }
});

export default router;
