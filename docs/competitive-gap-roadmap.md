# Competitive Gap Roadmap (CS2 Marketplace Baseline)

This document tracks current capability gaps against a practical CS.MONEY-like baseline.

## Snapshot

### Implemented
- Steam login/session, profile, seller listings, public marketplace browsing.
- Wallet ledger, payout request workflow, withdrawals, admin queue/risk/KYC/support surfaces.
- Pricing preview and audit primitives.

### Partial
- BOT vs P2P lanes exist as pricing/trade modes, but liquidity model is still unified.
- Execution queue and status pipeline exist, but core Steam offer lifecycle is still simplified.
- Compliance/ops controls exist, but some guardrails remain documentation-first.

### Missing
- Real Steam trade offer orchestration (create/accept/decline/cancel with robust reconciliation).
- True instant-liquidity bot inventory model and separation from P2P listing flow.
- Production-grade deposits/payment rails (non-mock), disputes/arbitration workflow.
- Large-catalog performance strategy (DB-native filtering/sorting at scale, deeper observability).

## Iteration A — Real Steam Execution + Settlement Integrity

Goal: replace simulated execution with verified Steam lifecycle and deterministic settlement.

- Integrate Steam trade offer operations for trade and withdrawal flows.
- Store external offer states/events and reconcile transitions by polling/webhooks.
- Complete trades only after verified upstream state; add robust failure/compensation paths.
- Tighten idempotency and replay protection for queue retries.

Exit criteria:
- No simulated offer IDs in production flow.
- Trade completion/withdrawal completion tied to validated upstream states.

## Iteration B — Liquidity Model and Risk-Hold Semantics

Goal: make BOT and P2P lanes materially different and operationally reliable.

- Introduce explicit site/bot liquidity inventory model and lane-specific pricing rules.
- Implement hold/escrow semantics end-to-end (not just available-balance updates).
- Expand risk policies for lane-specific abuse patterns and velocity controls.
- Add admin observability for lane health (fill rate, timeout rate, dead-letter by lane).

Exit criteria:
- BOT lane can fulfill from dedicated liquidity pool.
- P2P lane preserves listing-owner execution semantics with proper holds and release logic.

## Iteration C — Payments, Trust, and Scale

Goal: close key conversion/trust gaps and support higher load.

- Integrate real deposit and payout providers (card/crypto) with reconciliation.
- Add dispute and arbitration workflow linked to trades/withdrawals.
- Improve catalog/listings query performance with index-first and SQL-first filtering strategy.
- Expand incident metrics/alerts around sync failures, 5xx classes, and queue SLA.

Exit criteria:
- Non-mock cash-in/cash-out flows with auditable state transitions.
- Measurable p95 and error-rate targets sustained under expected traffic.

## Prioritization Notes

- Iteration A is the critical path; without real Steam execution guarantees, trust and conversion remain capped.
- Iteration B unlocks meaningful product differentiation for speed vs fee tradeoffs.
- Iteration C enables growth and retention once execution fundamentals are stable.

## Progress Log

### 2026-12-18 — Money-integrity hardening landed (pre-Iteration-A foundation)

Implemented (deployed from `main`):

- **Fee split at settlement:** sellers now receive the BASE price only; the
  liquidity fee and spread are captured on a platform revenue account
  (lazily bootstrapped `SYSTEM` user; ledger kind `fee`, reference
  `platform-fee-<tradeId>`). Previously the seller received `totalPrice`
  and the platform earned nothing on any trade.
- **Expiry enforcement:** `expiresAt` is now actually enforced — a sweeper
  flips stale trades to `expired`, releases the reserved item and refunds the
  buyer (idempotent reference `trade-expiry-refund-<tradeId>`), with a 24h
  self-heal pass for refunds that failed on the first attempt. Triggered by
  background workers, per-user lazy sweeps on trade reads, an admin endpoint
  (`POST /api/v1/admin/sweeper/run`) and a cron endpoint
  (`GET /api/cron/sweep`, Vercel Cron with `CRON_SECRET`).
- **Withdrawal SLA sweeper:** overdue `queued` withdrawals become
  `sla_breached` with the item returned to the owner's inventory, instead of
  locking the item forever.
- **Concurrency guards:** trade completion and expiry are compare-and-set
  (`.returning()` winner check), so concurrent confirm/expire/sweep calls can
  never double-settle.
- **DB hardening (requires `pnpm db:push` or `lib/db/sql/iteration-1-hardening.sql`):**
  `CHECK (available_balance >= 0)` / `CHECK (hold_balance >= 0)` on
  `wallet_accounts`, partial indexes backing the sweeper queries
  (`idx_trades_expiry_sweep`, `idx_withdraw_requests_sla_sweep`).

Deferred to the next iteration:

- Request-body validation via generated `@workspace/api-zod` schemas
  (current manual validation in money routes is strict and fully tested; the
  swap is a mechanical follow-up, deliberately not mixed into this change set).
- Deposit-intents moving from the in-memory map to a DB table — blocked on the
  same schema push and only relevant once real payment rails land
  (Iteration C); mock deposits stay gated off in production.

### 2026-12-18 — Iteration A (part 1): verified Steam offer reconciliation

Implemented:

- **Steam offer client** (`modules/steam/steam-offer-client.ts`): read-only
  IEconService/GetTradeOffer integration with the full `trade_offer_state`
  enum, timeout + error mapping, simulated-id detection (`SIM-`/`WDR-`) and a
  factory that returns `null` without `STEAM_API_KEY` (simulated mode stays
  the default until the platform Steam account + API key exist).
- **Reconciliation service** (`modules/steam/offer-reconciliation.service.ts`):
  settles trades only on upstream truth — accepted → settle (via the CAS-guarded
  `markTradeCompleted` with the fee split), in_escrow → `expiresAt` extended
  by 16 days so the expiry sweeper cannot refund an in-flight escrow,
  canceled/declined/expired/countered/invalid → trade `failed` + item released +
  buyer refunded (`trade-steam-fail-refund-<tradeId>`, unique reference).
  Withdrawals map the same way (accepted → `completed`, canceled → `failed` +
  item returned). Every decision is recorded as a `steam_offer_*` trade event.
- **Attach + reconcile admin endpoints:** `POST /admin/trades/{id}/attach-offer`
  and `POST /admin/withdrawals/{id}/attach-offer` bind a REAL Steam offer id
  (validated numeric) to a live trade/withdrawal; `POST .../reconcile` runs a
  single verification immediately. The sweeper, cron sweep and background
  workers auto-reconcile due offers (throttled to once per offer per minute to
  respect Steam Web API rate limits).
- **Self-confirm blocked for verified trades:** users get 409
  `TRADE_VERIFICATION_REQUIRED` when a trade carries a real offer — settlement
  now requires upstream truth or an explicit admin override (runbook
  procedure 10 documents the full flow and state matrix).

Still open in Iteration A (part 2+):

- Automatic offer CREATION from the platform bot account (needs a Steam login
  session / bot infrastructure; today an operator sends the offer in the
  Steam client and attaches its id — the verification loop is already real).
- Webhook/push-based state updates instead of polling once offer volume
  justifies it.

### 2026-12-19 — Iteration B (part 1): end-to-end hold/escrow semantics

Implemented:

- **Wallet hold lifecycle** (`modules/wallet/wallet.service.ts`):
  `placeTradeHold` moves buyer funds `available → hold` in ONE conditional
  UPDATE (atomic against double-spend; ledger debit `trade_purchase` with the
  dedicated reference `trade-hold-<tradeId>`); `settleTradeHold` drains the
  hold at settlement; `refundTradeFunds` releases it back to available on
  refunds — all three carry the same money-path guards as the classic
  debit/credit operations (conditional UPDATE winner check, UNIQUE ledger
  reference idempotency, loud `HOLD_BALANCE_MISSING` on integrity violations).
- **Trade creation** (`trade-router.service.ts`): the buyer's total price is
  now HELD (visible as `holdBalance` in the wallet endpoints/UI) instead of
  silently leaving the account at purchase; the post-commit compensation
  releases the hold when risk/enqueue steps fail.
- **Settlement atomicity** (`trade-executor.service.ts`): the hold is consumed
  INSIDE the same transaction that flips the trade to `completed` (drizzle
  savepoint), so a completed trade can never leave funds stuck in hold;
  seller/platform credits are unchanged.
- **Refund paths** (expiry sweeper, Steam-fail reconciliation, creation
  compensation): all three release the hold when present. Legacy in-flight
  trades (created before the hold rollout as direct debits) are detected via
  the missing `trade-hold-<tradeId>` ledger entry and refunded with a plain
  credit — same references, same idempotency, sweeper self-heal untouched.
- **Zero schema changes**: hold movements deliberately stay out of the ledger
  (it continues to mirror available-balance movements 1:1), so the Postgres
  `wallet_ledger_kind` enum and the production DB are untouched — no
  migration needed, deploy-safe alongside in-flight trades.

Still open in Iteration B (part 2+): dedicated BOT liquidity pool +
lane-specific pricing rules, lane-scoped risk policies, and lane health
observability (fill rate, timeout rate, dead-letter by lane).

### 2026-12-19 — Iteration B (part 2): dedicated BOT liquidity pool + lane observability

Implemented:

- **Lane enforcement** (`trade-router.service.ts`): BOT purchases now require
  a platform-owned item (the liquidity pool) and P2P purchases a user listing —
  the buyer can no longer pick a lane the item is not listed in
  (`BOT_LANE_REQUIRES_POOL_ITEM` / `P2P_LANE_REQUIRES_USER_ITEM`, 409).
- **Pool operations surface** (`routes/v1/admin.ts`): `GET /api/v1/admin/bot-pool`
  (stock + `{total, available}` summary), `POST /bot-pool/{itemId}/add`
  (moves an item into the pool: ownership → SYSTEM, status `available`;
  refuses items locked by active trades), `POST /bot-pool/{itemId}/retire`
  (takes a pool item off the market; re-adding later is possible).
- **Lane-aware public API** (`routes/v1/items.ts` + `openapi.yaml` →
  regenerated clients): every marketplace item now exposes `sellerType:
  "bot" | "user"`. The buy dialog derives the lane from it (BOT = instant
  pool delivery, P2P = user seller) instead of offering an invalid choice.
- **Lane health observability** (`GET /api/v1/admin/dashboard`): per-lane
  totals, completed/expired/failed counts, dead letters, fill and timeout
  rates.
- **Zero schema changes** — the pool is simply items owned by the SYSTEM
  account; lane-specific pricing stays as before (BOT 3%+5%, P2P 1%+2%).

Still open in Iteration B (part 3): lane-scoped risk policies/velocity
controls; SQL group-by aggregation for the dashboard once trade volume grows
(the current windowed fetch covers the whole table at today's scale).
