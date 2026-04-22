# Prelaunch and Postlaunch Checklist

## Prelaunch (T-24h)

- [ ] API env configured (`DATABASE_URL`, `SESSION_SECRET`, `FRONTEND_URL`).
- [ ] Marketplace env configured (`VITE_API_BASE_URL`).
- [ ] `SESSION_SECRET` rotated and stored in secret manager.
- [ ] DB migration applied and validated.
- [ ] CI green on release commit.
- [ ] Smoke checks passed (`pnpm smoke:release`).
- [ ] Manual Steam login flow verified on production URL.
- [ ] Catalog load + buy flow + withdrawal flow manually verified.

## Launch Window (T-0)

- [ ] Deploy API.
- [ ] Verify `/api/healthz` and `/api/readyz`.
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
