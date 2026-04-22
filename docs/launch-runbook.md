# YUDI Launch Runbook

## Environments

- `marketplace` (Vercel project root: `artifacts/yudi-marketplace`)
- `api-server` (Vercel project root: `artifacts/api-server`)

## Required Environment Variables

### API project

- `DATABASE_URL`
- `SESSION_SECRET` (>= 32 chars)
- `FRONTEND_URL` (public marketplace URL)
- `SESSION_COOKIE_SAMESITE=none`
- `SESSION_COOKIE_SECURE=true`
- `KV_REST_API_URL` and `KV_REST_API_TOKEN` (recommended for distributed rate limit)

### Marketplace project

- `VITE_API_BASE_URL` (public API origin, no trailing slash, no `/api` suffix)

## Deployment Checklist

1. Ensure DB schema is up to date (`pnpm db:push` against production DB).
2. Deploy API project.
3. Validate API endpoints:
   - `GET /api/healthz`
   - `GET /api/readyz`
4. Deploy marketplace project.
5. Run release smoke checks:
   - `SMOKE_API_BASE_URL=https://<api-origin> pnpm smoke:release`
6. Run manual Steam login E2E:
   - `/auth` -> Steam redirect -> callback -> user visible in header.
7. Confirm marketplace list loads and item detail opens.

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
- Alert conditions (minimum):
  - readiness endpoint returning `503` for > 3 minutes,
  - 5xx rate > 2% for 5 minutes,
  - Steam callback failures above baseline.

## Incident Response

1. Classify severity (auth outage, catalog outage, partial degradation).
2. Freeze deployments while incident is active.
3. Collect latest logs + failing request samples.
4. Apply hotfix or rollback.
5. Publish postmortem action items in this runbook.
