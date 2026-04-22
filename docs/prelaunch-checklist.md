# Prelaunch and Postlaunch Checklist

## Prelaunch (T-24h)

- [ ] API env configured (`DATABASE_URL`, `SESSION_SECRET`, `FRONTEND_URL`).
- [ ] Production API uses `KV_REST_API_URL` + `KV_REST_API_TOKEN` for distributed rate limiting (or accepted risk documented).
- [ ] `DATABASE_URL` points to managed external Postgres (not localhost/private-only host).
- [ ] If preview environment is used, `CORS_PREVIEW_ORIGIN_REGEX` is configured on API project.
- [ ] Marketplace env configured (`VITE_API_BASE_URL`).
- [ ] API build parity confirmed (`pnpm --filter @workspace/api-server run build` and Vercel `buildCommand: pnpm run build`).
- [ ] `SESSION_SECRET` rotated and stored in secret manager.
- [ ] DB migration applied and validated.
- [ ] CI green on release commit.
- [ ] Smoke checks passed (`pnpm smoke:release`).
- [ ] Manual Steam login flow verified on production URL.
- [ ] Catalog load + buy flow + withdrawal flow manually verified.

## Launch Window (T-0)

- [ ] Deploy API.
- [ ] Verify `/api/healthz` and `/api/readyz`.
- [ ] Verify `/api/v1/items?limit=1` returns 200 JSON.
- [ ] Deploy marketplace.
- [ ] Confirm homepage renders items.
- [ ] Confirm authenticated header state appears after Steam login.
- [ ] Confirm trade creation works for authenticated user.

## Postlaunch (T+1h)

- [ ] Track 5xx and auth callback errors.
- [ ] Check p95 latency and cold-start behavior.
- [ ] Verify no sustained `RATE_LIMITED` anomalies.
- [ ] Confirm no spike in support tickets on login/catalog.

## Canary/Fallback

- [ ] Keep previous known-good API and frontend deployments pinned.
- [ ] If critical error rate exceeds threshold, rollback both projects.
- [ ] After rollback, run smoke + login checks before reopening traffic.
