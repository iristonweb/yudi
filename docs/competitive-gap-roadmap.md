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
