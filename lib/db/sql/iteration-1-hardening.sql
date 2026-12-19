-- Iteration 1 money-integrity hardening (2026-12).
-- Mirrors lib/db/src/schema changes (wallet_accounts checks + sweeper partial
-- indexes). A later `pnpm db:push` against the same database would apply the
-- same definitions, so applying this file manually is optional — it exists to
-- harden production BEFORE the next schema push.
--
-- Run against the production Postgres (Neon/Supabase SQL editor works):
-- the DATABASE_URL configured in the api-server Vercel project.

-- 1. Balances can never go negative (defense in depth behind the conditional
--    UPDATE debit guard). NOTE: if an ALTER below fails, the table already
--    contains a negative balance — that is real money corruption from the
--    pre-hardening era; investigate it before re-running.
ALTER TABLE wallet_accounts
  ADD CONSTRAINT wallet_accounts_available_nonnegative CHECK (available_balance >= 0);

ALTER TABLE wallet_accounts
  ADD CONSTRAINT wallet_accounts_hold_nonnegative CHECK (hold_balance >= 0);

-- 2. Sweeper lookups (partial indexes match the sweeper WHERE clauses).
CREATE INDEX IF NOT EXISTS idx_trades_expiry_sweep
  ON trades (expires_at)
  WHERE status IN ('pending', 'offer_sent');

CREATE INDEX IF NOT EXISTS idx_withdraw_requests_sla_sweep
  ON withdraw_requests (sla_deadline_at)
  WHERE status = 'queued';

-- 3. Platform revenue visibility: the SYSTEM user (steam_id = 'SYSTEM') is
--    bootstrap-created lazily by the api-server on first trade completion;
--    no seed data required.
