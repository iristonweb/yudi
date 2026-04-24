# YUDI Launch Runbook

## Environments

- `marketplace` (Vercel project root: `artifacts/yudi-marketplace`)
- `api-server` (Vercel project root: `artifacts/api-server`)

## Required Environment Variables

### API project

- `DATABASE_URL` (must be externally reachable from Vercel; never `localhost`)
- `SESSION_SECRET` (>= 32 chars)
- `FRONTEND_URL` (public marketplace URL)
- `SESSION_COOKIE_SAMESITE=none`
- `SESSION_COOKIE_SECURE=true`
- `KV_REST_API_URL` and `KV_REST_API_TOKEN` (recommended for distributed rate limit)
- `CORS_PREVIEW_ORIGIN_REGEX` (recommended if you use preview frontend deployments)
- `ADMIN_USER_IDS` (comma-separated numeric user IDs for admin/risk/support operations)
- `ENABLE_BACKGROUND_WORKERS=true` (required for automatic trade/withdraw execution)
- `BACKGROUND_WORKER_INTERVAL_MS` (optional, defaults to 5000)

### Marketplace project

- `VITE_API_BASE_URL` (public API origin, no trailing slash, no `/api` suffix)

## Deployment Checklist

1. Ensure API build parity is correct before deploy:
   - `artifacts/api-server/vercel.json` must use `buildCommand: pnpm run build`.
   - Local verification from repo root: `pnpm --filter @workspace/api-server run build`.
2. Ensure DB schema is up to date (`pnpm db:push` against production DB).
   - Run `pnpm db:check` from repo root against the same `DATABASE_URL` to verify required tables/enums/columns/privileges for wallet + seller flows.
   - If the API deployment fails with DB/auth callback errors, first verify `DATABASE_URL` is not pointing to `localhost`.
3. Deploy API project.
4. Validate API endpoints:
   - `GET /api/healthz`
   - `GET /api/readyz`
   - `GET /api/v1/items?limit=1` (must return JSON list, not 500)
5. Deploy marketplace project.
6. Run release smoke checks:
   - `SMOKE_API_BASE_URL=https://<api-origin> pnpm smoke:release`
7. Run manual Steam login E2E:
   - `/auth` -> Steam redirect -> callback -> user visible in header.
8. Confirm marketplace list loads and item detail opens.
9. Confirm admin queue and metrics endpoints:
   - `GET /api/v1/admin/queue`
   - `GET /api/v1/ops/metrics`
   - `GET /api/v1/ops/metrics/prometheus`
10. Confirm wallet/payout flow:
   - `POST /api/v1/wallet/deposit/intent`
   - `POST /api/v1/wallet/deposit/confirm`
   - `POST /api/v1/payouts`

## Troubleshooting Fast Path

- `healthz` is OK, but `/api/v1/items` returns 500:
  - Production `DATABASE_URL` likely differs from the one used in local checks.
  - Re-check API env in Vercel and rerun deployment.
  - Run `pnpm db:check`; if it reports missing `items.pattern_index` or wallet tables, run `pnpm db:push` for that DB.
- `Sync Steam Inventory` fails with `502`:
  - Validate the exact request path: `GET /api/v1/inventory/{steamId}?refresh=true`.
  - If API JSON contains `code=STEAM_INVENTORY_FETCH_FAILED`, inspect `details.source`:
    - `steam_timeout` => upstream timeout or serverless duration pressure.
    - `steam_upstream_http` => Steam endpoint returned >= 400.
    - `steam_payload_unsuccessful` / `steam_payload_invalid_json` => Steam payload issue.
    - `steam_network` => network/DNS/TLS connectivity issue from runtime to Steam.
  - Use `details.requestId` (or `x-request-id` response header) to locate matching API runtime logs.
  - Confirm Steam inventory visibility is Public for the account being synced.
- Steam login redirects to `/auth?error=DATABASE_ERROR`:
  - API can reach Steam callback but fails on DB access in `findOrCreateUser`.
  - Verify `DATABASE_URL`, DB schema, and SSL requirements.

## Admin Security Model

- Admin API access is enforced by `requireAuth + requireAdmin`.
- `requireAdmin` checks authenticated `userId` against `ADMIN_USER_IDS` (comma-separated allowlist).
- There is no shared admin password endpoint in API routes.
- `ADMIN_USER_IDS` must be set in production before deployment.

## Rollback Procedure

1. In Vercel, promote previous stable deployment for API.
2. In Vercel, promote previous stable deployment for marketplace.
3. Re-run smoke checks and verify login/catalog.
4. If DB migration caused regression:
   - stop write operations,
   - rollback schema/data with DB runbook,
   - redeploy stable API build.

## Monitoring and Alerts

- Watch Vercel runtime logs for:
  - `"Steam callback failed"`
  - `"Readiness check failed"`
  - `RATE_LIMITED` spikes
  - `"KV_REST_API_URL/KV_REST_API_TOKEN not configured"` (means production uses in-memory limiter)
- Alert conditions (minimum):
  - readiness endpoint returning `503` for > 3 minutes,
  - 5xx rate > 2% for 5 minutes,
  - Steam callback failures above baseline,
  - `execution_jobs.dead_letter` above threshold,
  - open `risk_flags` growth above baseline.

## Incident Response

1. Classify severity (auth outage, catalog outage, partial degradation).
2. Freeze deployments while incident is active.
3. Collect latest logs + failing request samples.
4. Apply hotfix or rollback.
5. Publish postmortem action items in this runbook.
