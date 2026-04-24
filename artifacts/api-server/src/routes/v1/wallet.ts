import { Router } from "express";
import { db } from "@workspace/db";
import { walletAccountsTable, walletLedgerEntriesTable } from "@workspace/db/schema";
import { desc, eq } from "drizzle-orm";
import { requireAuth } from "../../middleware/auth.js";
import { ForbiddenError, ValidationError } from "../../core/errors.js";
import { walletService } from "../../modules/wallet/wallet.service.js";
import { defaultRateLimit, strictRateLimit } from "../../middleware/rate-limit.js";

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
    const snapshot = await walletService.getSnapshot(req.user!.userId);
    res.status(201).json(snapshot);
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
