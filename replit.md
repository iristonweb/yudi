# N4R — CS2 Skin Marketplace

## Overview

N4R is a CS2 skin marketplace with a hybrid Bot + P2P trading model, transparent pricing, guaranteed SLA on withdrawals, and a trust layer. Built as a pnpm monorepo with TypeScript strict mode throughout.

## Stack

- **Monorepo tool**: pnpm workspaces
- **Node.js version**: 24
- **Package manager**: pnpm
- **TypeScript version**: 5.9
- **API framework**: Express 5
- **Database**: PostgreSQL + Drizzle ORM
- **Validation**: Zod (`zod/v4`), `drizzle-zod`
- **API codegen**: Orval (from OpenAPI spec)
- **Build**: esbuild (CJS bundle)
- **Frontend**: React + Vite + Tailwind + Zustand (N4R Marketplace artifact)

## Key Commands

- `pnpm run typecheck` — full typecheck across all packages
- `pnpm run build` — typecheck + build all packages
- `pnpm --filter @workspace/api-spec run codegen` — regenerate API hooks and Zod schemas from OpenAPI spec
- `pnpm --filter @workspace/db run push` — push DB schema changes (dev only)
- `pnpm --filter @workspace/api-server run dev` — run API server locally

## Architecture

### Modules (backend)

- **auth** — Steam OpenID OAuth, JWT signing/verification (HS256 via SESSION_SECRET), user creation
- **pricing** — TransparentPricingService: price = market_base + liquidity_fee + spread. Every calculation logged to price_audit_logs.
- **trading** — TradeRouterService: Bot (instant, 5% spread) vs P2P (queued, 2% spread). Idempotency key deduplication.
- **withdrawals** — WithdrawalService: creates SLA-tracked requests (30-min window), reserves item atomically
- **inventory** — Stub (Phase 2: Steam tradeoffer-manager integration)

### Pricing Config (transparent)
- Bot: liquidity_fee=3%, spread=5% → total ≈ 8% over base
- P2P: liquidity_fee=1%, spread=2% → total ≈ 3% over base

### Database Schema
- `users` — steamId, displayName, trustScore, kycStatus, dailyWithdrawLimit
- `items` — assetId, marketHashName, condition, float, rarity, status, marketBasePrice
- `trades` — buyerId, sellerId, itemId, tradeType (bot/p2p), status machine, pricing breakdown, idempotencyKey
- `price_audit_logs` — full calculation audit trail for every price event
- `withdraw_requests` — userId, itemId, status, SLA deadline, compensation tracking

### Key Environment Variables
- `SESSION_SECRET` — JWT signing secret (must be set in production)
- `DATABASE_URL` — PostgreSQL connection string (auto-provisioned by Replit)

## API Routes (v1)

| Method | Path | Description |
|--------|------|-------------|
| GET | /api/healthz | Health check |
| GET | /api/v1/auth/steam/url | Get Steam OAuth redirect URL |
| GET | /api/v1/auth/steam/callback | Steam OAuth callback |
| GET | /api/v1/auth/me | Current user (JWT required) |
| POST | /api/v1/auth/logout | Logout |
| GET | /api/v1/users/:userId | Get user profile |
| PATCH | /api/v1/users/:userId | Update profile (own only) |
| GET | /api/v1/inventory/:steamId | Steam inventory (stub — Phase 2) |
| POST | /api/v1/pricing/calculate | Calculate price breakdown |
| GET | /api/v1/pricing/audit-logs | Price audit log history |
| GET | /api/v1/trading/trades | List trades |
| POST | /api/v1/trading/trades | Create trade (Bot or P2P) |
| GET | /api/v1/trading/trades/:tradeId | Get trade details |
| GET | /api/v1/withdrawals | List withdrawal requests |
| POST | /api/v1/withdrawals | Request withdrawal |
| GET | /api/v1/withdrawals/:withdrawalId | Get withdrawal details |

## Frontend Pages

- **`/`** — Marketplace homepage: hero, stats bar, item listings grid, "How It Works"
- **`/auth`** — Steam login via OpenID, handles `?token=` callback redirect
- **`/trades`** — Trade list with type/status badges and price breakdown
- **`/trades/:tradeId`** — Trade detail: status timeline, full price breakdown, metadata
- **`/withdrawals`** — Withdrawal list with real-time SLA countdown timers
- **`/pricing`** — Pricing formula explainer + interactive calculator + audit log
- **`/profile`** — User profile with trust score bar, KYC status, trade URL + email settings

### Frontend Tech
- Router: Wouter
- State: TanStack Query (React Query)
- Auth: JWT stored in localStorage under `n4r_token`, auto-attached via `setAuthTokenGetter`
- API hooks: generated from OpenAPI spec via Orval (`@workspace/api-client-react`)
- Design: Space Grotesk (headings) + JetBrains Mono (data), dark-first with blue primary accent

## Phase 2 (Cursor)
- Steam Web API integration: real inventory sync, inspect links, float values
- node-steam-user + steam-tradeoffer-manager: bot pool, trade offer state machine
- Redis + BullMQ: queued jobs for trade processing, SLA monitoring worker
- SLA engine: cron job checking slaDeadlineAt, auto-compensation on breach
- Trust scoring system: trade history, KYC, new-user limits
- Real market price oracle: Steam Market API, third-party pricing feeds
- Fraud detection: IP/device fingerprint, velocity limits, suspicious pattern detection
- Testing: Jest + Supertest, Steam API mocks, coverage >70% on core
