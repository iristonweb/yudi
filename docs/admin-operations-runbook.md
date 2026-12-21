# Admin Operations Runbook

This runbook is for operating admin and ops tasks without a dedicated admin panel.

## Prerequisites

- API base URL (`API_BASE_URL`), for example `https://api.example.com`.
- Admin user id listed in `ADMIN_USER_IDS`.
- Auth token from `/api/v1/auth/steam/callback` flow.
- `Content-Type: application/json` and `Authorization: Bearer <TOKEN>` headers for all admin/ops requests.

## Daily Control Loop

1. Pull queue and metrics:
   - `GET /api/v1/admin/dashboard`
   - `GET /api/v1/admin/queue`
   - `GET /api/v1/ops/metrics`
2. Review risk and support:
   - `GET /api/v1/admin/risk-flags`
   - Use `openSupportTickets` from dashboard and ticket ids from incident traces.
   - `GET /api/v1/support/tickets` is user-scoped and **not** an admin queue endpoint.
3. Clear blocked operations:
   - Resolve risk flags where evidence is sufficient.
   - Process payout/KYC decisions.
   - Assign support tickets.

## Core Procedures

## 1) Queue Health

- Endpoint: `GET /api/v1/admin/dashboard`
- Endpoint: `GET /api/v1/admin/queue`
- Success criteria:
  - Dashboard counters are stable and trending down during manual intervention windows.
  - `jobs[].status` does not accumulate in `dead_letter`.
  - `nextRunAt` is recent and moving.
- If queue stalls:
  1. Run executor manually (`POST /api/v1/admin/executor/run`).
  2. Re-check queue + ops metrics.
  3. Escalate when dead-letter keeps increasing.

## 2) Manual Executor Run

- Endpoint: `POST /api/v1/admin/executor/run`
- Payload example:

```json
{
  "limit": 50
}
```

- Verify:
  - response `processed > 0` for backlog periods,
  - queue length decreases after rerun.

## 3) Payout Decision

- Endpoint: `POST /api/v1/admin/payouts/{payoutId}/decision`
- Approve payload:

```json
{
  "action": "approve",
  "note": "KYC verified, velocity checks passed."
}
```

- Reject payload:

```json
{
  "action": "reject",
  "note": "High-risk payout pattern. Manual review required."
}
```

- Post-checks:
  - Request status changed (`processing` for approve, `cancelled` for reject).
  - Related risk/support ticket updated if needed.

## 4) KYC Decision

- Endpoint: `POST /api/v1/admin/kyc/{reviewId}/decision`
- Payload example:

```json
{
  "action": "approve",
  "note": "Document validated against profile data."
}
```

- Reject payload:

```json
{
  "action": "reject",
  "note": "Document mismatch with profile data."
}
```

- Post-checks:
  - `kyc_reviews.status` updated,
  - user profile reflects `verified` or `rejected`.

## 5) Resolve Risk Flag

- Endpoint: `GET /api/v1/admin/risk-flags` (list and choose `flagId`)
- Endpoint: `POST /api/v1/admin/risk-flags/{flagId}/resolve`
- Payload example:

```json
{
  "note": "False positive confirmed by inventory history."
}
```

- Post-checks:
  - flag no longer appears in open risk list.

## 6) Assign Support Ticket

- Endpoint: `POST /api/v1/admin/support/{ticketId}/assign`
- Payload example:

```json
{
  "assignee": "support-operator-eu"
}
```

- Post-checks:
  - ticket status changes to `in_progress`,
  - user gets an in-app notification.

## 7) Manual Trade Completion

- Endpoint: `POST /api/v1/admin/trades/{tradeId}/complete`
- Use only when trade offer completed on Steam side, but job reconciliation is delayed.
- Payload: empty body
- Post-checks:
  - Trade transitions to `completed`,
  - related queue jobs reduce after next refresh.

## 8) Catalog Sync Trigger

- Endpoint: `POST /api/v1/admin/catalog/sync`
- Payload example (full backfill pass):

```json
{
  "query": "",
  "count": 100,
  "maxPages": 200
}
```

- Post-checks:
  - `success: true`,
  - `upserted` and `pages` are greater than zero,
  - catalog endpoint `GET /api/v1/items/catalog?limit=20` returns populated data.

## 9) Sweeper Run (expired trades / overdue withdrawals)

- What it does (all steps idempotent, safe to re-run):
  - flips stale trades (`pending`/`offer_sent` past `expiresAt`) to `expired`,
  - releases their reserved items back to `available`,
  - refunds buyers to the last cent (ledger reference `trade-expiry-refund-<tradeId>`),
  - retries refunds that failed earlier (self-heal window: 24h),
  - marks overdue `queued` withdrawals as `sla_breached` and returns their items.
- Manual endpoint (admin session): `POST /api/v1/admin/sweeper/run`

```json
{
  "limit": 200
}
```

- Scheduled endpoint (no admin session): `GET /api/cron/sweep` — Vercel Cron calls it
  with `Authorization: Bearer $CRON_SECRET` (see `.env.example`; configured in the
  Vercel project env). Hobby plans only fire crons once a day, so also keep this
  endpoint in the daily control loop when there is no Pro plan.
- The sweeper and the cron also reconcile trades/withdrawals against real Steam
  offer states (`verifiedTrades`/`steamFailedTrades`/`verifiedWithdrawals`/
  `steamFailedWithdrawals` in the response) — see procedure 10.
- Post-checks:
  - `expiredTrades` / `refundedTrades` / `sweptWithdrawals` counters make sense
    against dashboard backlog,
  - no new `pending` trades older than their SLA window (15 min BOT / 60 min P2P)
    remain after two consecutive runs — if they do, the executor is stuck:
    run the manual executor (procedure 2) and check dead-letter jobs.
- Money-path note: buyer refunds and seller settlements use UNIQUE ledger
  references, so re-running the sweeper can never double-pay anyone.
- Hold semantics (Iteration B): buyer funds for a new trade move
  `available → hold` at creation (ledger debit `trade-hold-<tradeId>` marks the
  trade as hold-based). Refunds release `hold → available`; settlement drains
  the hold inside the completion transaction. Trades created BEFORE the hold
  rollout (direct debits, no `trade-hold-` entry) are still refunded with a
  plain credit — both paths share the same references and idempotency. If a
  refund or settlement logs `HOLD_BALANCE_MISSING`, the hold entry exists but
  the funds are gone — treat it as a money-integrity incident, do NOT re-run
  blindly; reconcile the account's ledger against its balances first.

## 10) Steam Offer Verification (real trade execution)

Prerequisite: `STEAM_API_KEY` set on the api-server (a key bound to the
PLATFORM'S Steam account — the key can only see offers where that account is
the sender or the recipient). Without the key the marketplace stays in
simulated mode (`SIM-`/`WDR-` offer ids) and this procedure does not apply.

Attaching a real offer (after sending the actual Steam trade offer from the
platform account in the Steam client):

- For a trade: `POST /api/v1/admin/trades/{tradeId}/attach-offer`

```json
{
  "offerId": "1234567890123456789"
}
```

- For a withdrawal: `POST /api/v1/admin/withdrawals/{withdrawalId}/attach-offer`
  (same payload). The withdrawal must still be `queued`/`processing`/`sent`.
- Reconcile immediately after attaching (otherwise cron/workers pick it up):

  - `POST /api/v1/admin/trades/{tradeId}/reconcile` → `{"action": "..."}`
  - `POST /api/v1/admin/withdrawals/{withdrawalId}/reconcile` → `{"action": "..."}`

State mapping (what the reconciler does with the upstream Steam state):

| Steam state | Trade action | Withdrawal action |
| --- | --- | --- |
| `accepted` (3) | settle: seller paid base price, platform captures fee, item sold | status `completed`, user notified |
| `in_escrow` (10) | settle deferred; `expiresAt` extended by 16 days so the expiry sweeper cannot refund an in-flight escrow | status `completed` (offer was accepted; Steam holds items up to 15 days) |
| `active` (2) / `created_needs_confirmation` (9) | waiting — no action | waiting — no action |
| not visible to the key (`null`) | `unknown` — no action; check the offer id and that the offer involves the platform account | same |
| `canceled` / `declined` / `expired` / `countered` / `invalid` / `invalid_items` / `canceled_by_second_factor` | trade `failed`, item released, buyer refunded (`trade-steam-fail-refund-<tradeId>`) | status `failed`, item returned to inventory, user notified |

Operational notes:

- Users cannot self-confirm a trade that has a REAL offer attached — the API
  returns 409 `TRADE_VERIFICATION_REQUIRED`; settlement happens only through
  verified reconciliation or an explicit admin completion (procedure 7, use
  with evidence).
- Reconciliation writes `steam_offer_*` events into the trade event log
  (`GET /api/v1/trades/{tradeId}/events`) — the audit trail for every state
  decision.
- Polling is throttled (max once per offer per minute per process) to respect
  Steam Web API rate limits.

## 11) BOT Liquidity Pool (dedicated BOT-lane stock)

The BOT lane fulfills instantly from the platform's own inventory: items owned
by the SYSTEM account (lazily bootstrapped user "YUDI Platform", steamId
`SYSTEM`). P2P trades are user listings; the router rejects lane/ownership
mismatches (409 `BOT_LANE_REQUIRES_POOL_ITEM` / `P2P_LANE_REQUIRES_USER_ITEM`).

- List pool stock: `GET /api/v1/admin/bot-pool` → items + summary
  `{total, available}`.
- Add an item to the pool: `POST /api/v1/admin/bot-pool/{itemId}/add` —
  transfers ownership to SYSTEM and lists it as `available`. Refuses items
  locked by an active trade (`reserved` / `in_trade` / `sold`).
- Take a pool item off the market: `POST /api/v1/admin/bot-pool/{itemId}/retire`
  (status → `withdrawn`, stays platform-owned; re-add later with `add`).
- Post-checks:
  - the item shows in `GET /api/v1/admin/bot-pool` with status `available`,
  - on the marketplace it now appears with `sellerType: "bot"`,
  - a BOT-lane purchase of it proceeds; a P2P purchase returns 409.
- Lane health: `GET /api/v1/admin/dashboard` → `laneHealth[]` (fill rate,
  timeout rate, dead letters per lane). A rising bot-lane `timeoutRate` means
  pool delivery SLA is slipping — check the executor queue (procedures 1 and 2).

## 12) Steam Inventory Sync Troubleshooting ("my skins do not show up")

User inventory sync (`GET /api/v1/inventory/{steamId}` → home page
"Sync Steam Inventory" / «Синхронизировать») pulls the user's public CS2
inventory from steamcommunity.com into `items` and shows it in the
«Мой инвентарь Steam» section on the home page. Two-layer strategy: legacy
`/profiles/{id}/inventory/json/730/2/` first (Steam blocks anonymous
server-side calls to the modern `/inventory/{id}/730/2` endpoint with
401/403), modern endpoint as fallback, browser-like headers, one 429 retry
honoring Retry-After (skipped when Retry-After exceeds the in-request wait
cap — retrying inside that window only burns the attempt).

Rate-limit resilience (this is the part users hit most from prod):

- **Live-sync throttle.** At most one live Steam fetch per Steam ID per
  `STEAM_INVENTORY_MIN_SYNC_INTERVAL_MS` (default 60 s, cap 600 s). Within
  the window the latest synced inventory is served (memory cache, else DB
  rows) with `cached=true` and a `syncWarning` about throttling — repeated
  «Синхронизировать» clicks can no longer earn the whole deployment a 429.
- **Stale-if-error.** When a live sync fails with `STEAM_INVENTORY_RATE_LIMITED`
  or `STEAM_INVENTORY_FETCH_FAILED` and the user has previously synced items,
  the last successful sync is served from the DB (`items` where
  `status != 'withdrawn'`, `cachedAt` = max `updated_at`) with a stale-data
  warning instead of a 503 — the UI shows the skins plus a "данные последнего
  синка" notice. `STEAM_INVENTORY_PRIVATE` is exempt: it stays a hard 403
  because hiding it would conceal the exact Steam setting the user must
  change. The hard 503/502 only happens when the user has never synced
  anything successfully.

Symptom → diagnosis table:

| User sees | API error code | Cause | Fix |
| --- | --- | --- | --- |
| "Steam inventory is private…" + RU hint | `STEAM_INVENTORY_PRIVATE` (403) | Profile/inventory visibility is Private in Steam | User opens Steam → Settings → Privacy → Inventory: **Public**, presses Sync again. No server action needed. |
| "Steam is rate limiting…" | `STEAM_INVENTORY_RATE_LIMITED` (503) | Steam throttled the server IP **and the user has no previous sync in the DB** (otherwise stale data is served instead of an error) | Wait ~60 s, retry. If it persists in prod, set `STEAM_INVENTORY_BASE_URL` (below). |
| Items shown + «данные последнего успешного синка» notice | — (200, `cached=true`, stale `cachedAt`) | Live sync was throttled or Steam rate-limited it; last successful sync served from the DB | Nothing to fix; user can re-sync after ~60 s for fresh data. |
| Empty inventory section, no error | — (trusted sync, 0 items) | No CS2 items in the inventory, or items are not marketable | Verify in the Steam client; `diagnostics.skippedMissingMarketHash` shows filtered items. |
| Generic "Steam inventory endpoint is unavailable" | `STEAM_INVENTORY_FETCH_FAILED` (502) | Steam 5xx/timeout or payload changed | Check logs `Steam inventory sync failed` with `steamSyncErrorDetails`. |

Operational notes:

- Response `diagnostics.endpoint` tells which layer answered
  (`legacy` or `paginated`) — the fastest signal that a Steam change landed.
- Sync results are cached 60 s per Steam ID; `?refresh=true` bypasses the
  cache but NOT the live-sync throttle.
- `POST /api/v1/inventory/bots/sync` (BOT pool seeding) uses the same pipeline,
  so the same table applies to missing BOT stock.

Datacenter-IP blocking (Vercel/AWS): Steam may keep answering 403/429/empty
responses even for public inventories when called from cloud IPs. Deploy a
tiny reverse proxy on a residential IP that forwards to
`https://steamcommunity.com` and set `STEAM_INVENTORY_BASE_URL=https://<relay>`
in the API environment — no code change required. Before wiring it up verify
with `curl -H "User-Agent: Mozilla/5.0" "$BASE/profiles/<steamId>/inventory/json/730/2/?l=english"`
returning `{"success":true,"rgInventory":{…}}`.

## Before/After Checklists

## Before high-impact admin action

- Confirm request id / payout id / review id references correct user.
- Confirm no duplicate ticket/decision is already processed.
- Capture current snapshot (`queue`, `ops`, relevant resource id).

## After high-impact admin action

- Verify expected status transition.
- Write short operator note with reason and timestamp.
- Re-query endpoint to ensure persistence.
- If action affects funds or compliance, link evidence in incident/compliance tracker.
