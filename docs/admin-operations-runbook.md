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
