-- Full Postgres schema for YUDI API (auth, marketplace items, trades, pricing audit, withdrawals).
-- Source of truth: lib/db/src/schema/*.ts — keep in sync with Drizzle.
--
-- Apply:
--   A) From repo root: DATABASE_URL in .env → `pnpm db:push` (recommended; diffs against existing DB)
--   B) New empty DB only: run this file in Neon/Supabase SQL editor (then use db:push for future changes)

CREATE TABLE IF NOT EXISTS "reviews" (
  "id" serial PRIMARY KEY,
  "user_id" integer NOT NULL REFERENCES "users" ("id"),
  "rating" integer NOT NULL,
  "text" text NOT NULL,
  "status" text NOT NULL DEFAULT 'approved',
  "created_at" timestamp NOT NULL DEFAULT now(),
  "updated_at" timestamp NOT NULL DEFAULT now()
);
CREATE UNIQUE INDEX IF NOT EXISTS "uq_reviews_user" ON "reviews" ("user_id");
CREATE INDEX IF NOT EXISTS "idx_reviews_status_created" ON "reviews" ("status", "created_at");


CREATE TYPE "kyc_status" AS ENUM ('none', 'pending', 'verified', 'rejected');

CREATE TYPE "item_condition" AS ENUM (
  'factory_new',
  'minimal_wear',
  'field_tested',
  'well_worn',
  'battle_scarred'
);

CREATE TYPE "item_status" AS ENUM (
  'available',
  'reserved',
  'in_trade',
  'sold',
  'withdrawn'
);

CREATE TYPE "trade_type" AS ENUM ('bot', 'p2p');

CREATE TYPE "trade_status" AS ENUM (
  'pending',
  'offer_sent',
  'accepted',
  'declined',
  'cancelled',
  'completed',
  'failed',
  'expired'
);

CREATE TYPE "withdraw_status" AS ENUM (
  'queued',
  'processing',
  'sent',
  'completed',
  'failed',
  'sla_breached',
  'compensated'
);

-- users: Steam auth, profile, KYC, limits
CREATE TABLE "users" (
  "id" serial PRIMARY KEY,
  "steam_id" text NOT NULL UNIQUE,
  "display_name" text NOT NULL,
  "avatar_url" text,
  "email" text,
  "trust_score" integer NOT NULL DEFAULT 50,
  "trade_url" text,
  "kyc_status" "kyc_status" NOT NULL DEFAULT 'none',
  "is_active" boolean NOT NULL DEFAULT true,
  "daily_withdraw_limit" numeric(12, 2) NOT NULL DEFAULT '500.00',
  "created_at" timestamp NOT NULL DEFAULT now(),
  "updated_at" timestamp NOT NULL DEFAULT now()
);

-- items: marketplace listings (owner_id → users)
CREATE TABLE "items" (
  "id" serial PRIMARY KEY,
  "asset_id" text NOT NULL,
  "steam_item_id" text NOT NULL,
  "owner_id" integer NOT NULL REFERENCES "users" ("id"),
  "market_hash_name" text NOT NULL,
  "inspect_url" text,
  "icon_url" text,
  "condition" "item_condition",
  "float" numeric(10, 8),
  "rarity" text,
  "is_stat_trak" boolean NOT NULL DEFAULT false,
  "is_souvenir" boolean NOT NULL DEFAULT false,
  "status" "item_status" NOT NULL DEFAULT 'available',
  "listed_price" numeric(12, 2),
  "market_base_price" numeric(12, 2),
  "created_at" timestamp NOT NULL DEFAULT now(),
  "updated_at" timestamp NOT NULL DEFAULT now()
);

CREATE UNIQUE INDEX "uq_items_owner_asset" ON "items" ("owner_id", "asset_id");
CREATE INDEX "idx_items_status" ON "items" ("status");
CREATE INDEX "idx_items_market_hash_name" ON "items" ("market_hash_name");
CREATE INDEX "idx_items_owner_id" ON "items" ("owner_id");

-- skin_catalog: normalized Steam marketplace catalog
CREATE TABLE "skin_catalog" (
  "id" serial PRIMARY KEY,
  "steam_item_id" text NOT NULL,
  "market_hash_name" text NOT NULL,
  "display_name" text NOT NULL,
  "weapon_type" text,
  "weapon_category" text,
  "rarity" text,
  "quality" text,
  "is_stat_trak" boolean NOT NULL DEFAULT false,
  "is_souvenir" boolean NOT NULL DEFAULT false,
  "icon_url" text,
  "market_price" numeric(12, 2),
  "first_seen_at" timestamp NOT NULL DEFAULT now(),
  "last_seen_at" timestamp NOT NULL DEFAULT now(),
  "created_at" timestamp NOT NULL DEFAULT now(),
  "updated_at" timestamp NOT NULL DEFAULT now()
);

CREATE UNIQUE INDEX "uq_skin_catalog_market_hash_name" ON "skin_catalog" ("market_hash_name");
CREATE INDEX "idx_skin_catalog_steam_item_id" ON "skin_catalog" ("steam_item_id");
CREATE INDEX "idx_skin_catalog_weapon_category" ON "skin_catalog" ("weapon_category");
CREATE INDEX "idx_skin_catalog_rarity" ON "skin_catalog" ("rarity");

-- price_audit_logs: transparent pricing / calculator
CREATE TABLE "price_audit_logs" (
  "id" serial PRIMARY KEY,
  "item_id" integer REFERENCES "items" ("id"),
  "market_hash_name" text NOT NULL,
  "market_base_price" numeric(12, 2) NOT NULL,
  "liquidity_fee" numeric(12, 2) NOT NULL,
  "liquidity_fee_percent" numeric(5, 4) NOT NULL,
  "spread" numeric(12, 2) NOT NULL,
  "spread_percent" numeric(5, 4) NOT NULL,
  "final_price" numeric(12, 2) NOT NULL,
  "price_source" text NOT NULL DEFAULT 'steam_market',
  "trade_type" text NOT NULL,
  "metadata" jsonb,
  "calculated_at" timestamp NOT NULL DEFAULT now()
);

CREATE INDEX "idx_price_audit_logs_item_id" ON "price_audit_logs" ("item_id");
CREATE INDEX "idx_price_audit_logs_calculated_at" ON "price_audit_logs" ("calculated_at");

-- trades: bot / P2P
CREATE TABLE "trades" (
  "id" serial PRIMARY KEY,
  "buyer_id" integer NOT NULL REFERENCES "users" ("id"),
  "seller_id" integer REFERENCES "users" ("id"),
  "item_id" integer NOT NULL REFERENCES "items" ("id"),
  "trade_type" "trade_type" NOT NULL,
  "status" "trade_status" NOT NULL DEFAULT 'pending',
  "base_price" numeric(12, 2) NOT NULL,
  "liquidity_fee" numeric(12, 2) NOT NULL,
  "spread" numeric(12, 2) NOT NULL,
  "total_price" numeric(12, 2) NOT NULL,
  "steam_trade_offer_id" text,
  "bot_steam_id" text,
  "idempotency_key" text UNIQUE,
  "expires_at" timestamp,
  "completed_at" timestamp,
  "created_at" timestamp NOT NULL DEFAULT now(),
  "updated_at" timestamp NOT NULL DEFAULT now()
);

CREATE INDEX "idx_trades_buyer_id" ON "trades" ("buyer_id");
CREATE INDEX "idx_trades_seller_id" ON "trades" ("seller_id");
CREATE INDEX "idx_trades_item_id" ON "trades" ("item_id");
CREATE INDEX "idx_trades_created_at" ON "trades" ("created_at");

-- withdraw_requests: withdrawal pipeline
CREATE TABLE "withdraw_requests" (
  "id" serial PRIMARY KEY,
  "user_id" integer NOT NULL REFERENCES "users" ("id"),
  "item_id" integer NOT NULL REFERENCES "items" ("id"),
  "trade_id" integer REFERENCES "trades" ("id"),
  "status" "withdraw_status" NOT NULL DEFAULT 'queued',
  "trade_url" text NOT NULL,
  "steam_trade_offer_id" text,
  "sla_deadline_at" timestamp NOT NULL,
  "sla_breach" boolean NOT NULL DEFAULT false,
  "compensation_amount" numeric(12, 2),
  "compensation_paid_at" timestamp,
  "failure_reason" text,
  "created_at" timestamp NOT NULL DEFAULT now(),
  "updated_at" timestamp NOT NULL DEFAULT now()
);

CREATE INDEX "idx_withdraw_requests_user_id" ON "withdraw_requests" ("user_id");
CREATE INDEX "idx_withdraw_requests_status" ON "withdraw_requests" ("status");

ALTER TABLE "items" ADD COLUMN "pattern_index" integer;
ALTER TABLE "items" ADD COLUMN "stickers" jsonb;

CREATE TABLE "trade_events" (
  "id" serial PRIMARY KEY,
  "trade_id" integer NOT NULL REFERENCES "trades" ("id"),
  "event_type" text NOT NULL,
  "event_status" text NOT NULL,
  "actor" text NOT NULL DEFAULT 'system',
  "payload" jsonb,
  "created_at" timestamp NOT NULL DEFAULT now()
);

CREATE INDEX "idx_trade_events_trade_id" ON "trade_events" ("trade_id");
CREATE INDEX "idx_trade_events_created_at" ON "trade_events" ("created_at");

CREATE TYPE "execution_job_type" AS ENUM ('trade_execution', 'withdrawal_execution');
CREATE TYPE "execution_job_status" AS ENUM (
  'queued',
  'processing',
  'succeeded',
  'failed',
  'dead_letter'
);

CREATE TABLE "execution_jobs" (
  "id" serial PRIMARY KEY,
  "job_type" "execution_job_type" NOT NULL,
  "status" "execution_job_status" NOT NULL DEFAULT 'queued',
  "trade_id" integer REFERENCES "trades" ("id"),
  "withdrawal_id" integer REFERENCES "withdraw_requests" ("id"),
  "dedupe_key" text NOT NULL UNIQUE,
  "attempts" integer NOT NULL DEFAULT 0,
  "max_attempts" integer NOT NULL DEFAULT 5,
  "last_error" text,
  "next_run_at" timestamp NOT NULL DEFAULT now(),
  "payload" jsonb,
  "created_at" timestamp NOT NULL DEFAULT now(),
  "updated_at" timestamp NOT NULL DEFAULT now()
);

CREATE INDEX "idx_execution_jobs_status_next_run" ON "execution_jobs" ("status", "next_run_at");
CREATE INDEX "idx_execution_jobs_trade_id" ON "execution_jobs" ("trade_id");
CREATE INDEX "idx_execution_jobs_withdrawal_id" ON "execution_jobs" ("withdrawal_id");

CREATE TYPE "wallet_account_type" AS ENUM ('main', 'hold', 'bonus');
CREATE TYPE "wallet_currency" AS ENUM ('USD', 'USDT', 'BTC');
CREATE TYPE "wallet_ledger_direction" AS ENUM ('credit', 'debit');
CREATE TYPE "wallet_ledger_kind" AS ENUM (
  'deposit',
  'trade_purchase',
  'trade_sale_hold',
  'hold_release',
  'withdrawal',
  'fee',
  'manual_adjustment'
);

CREATE TABLE "wallet_accounts" (
  "id" serial PRIMARY KEY,
  "user_id" integer NOT NULL REFERENCES "users" ("id"),
  "account_type" "wallet_account_type" NOT NULL DEFAULT 'main',
  "currency" "wallet_currency" NOT NULL DEFAULT 'USD',
  "available_balance" numeric(14, 2) NOT NULL DEFAULT '0.00',
  "hold_balance" numeric(14, 2) NOT NULL DEFAULT '0.00',
  "updated_reason" text,
  "created_at" timestamp NOT NULL DEFAULT now(),
  "updated_at" timestamp NOT NULL DEFAULT now()
);

CREATE UNIQUE INDEX "uq_wallet_accounts_user_type_currency"
  ON "wallet_accounts" ("user_id", "account_type", "currency");
CREATE INDEX "idx_wallet_accounts_user_id" ON "wallet_accounts" ("user_id");

CREATE TABLE "wallet_ledger_entries" (
  "id" serial PRIMARY KEY,
  "account_id" integer NOT NULL REFERENCES "wallet_accounts" ("id"),
  "direction" "wallet_ledger_direction" NOT NULL,
  "kind" "wallet_ledger_kind" NOT NULL,
  "amount" numeric(14, 2) NOT NULL,
  "reference_id" text NOT NULL UNIQUE,
  "trade_id" integer REFERENCES "trades" ("id"),
  "withdrawal_id" integer REFERENCES "withdraw_requests" ("id"),
  "metadata" text,
  "created_at" timestamp NOT NULL DEFAULT now()
);

CREATE INDEX "idx_wallet_ledger_entries_account_id" ON "wallet_ledger_entries" ("account_id");
CREATE INDEX "idx_wallet_ledger_entries_trade_id" ON "wallet_ledger_entries" ("trade_id");
CREATE INDEX "idx_wallet_ledger_entries_created_at" ON "wallet_ledger_entries" ("created_at");

CREATE TYPE "payout_method" AS ENUM ('card', 'crypto');
CREATE TYPE "payout_status" AS ENUM (
  'queued',
  'risk_review',
  'processing',
  'paid',
  'failed',
  'cancelled'
);

CREATE TABLE "payout_requests" (
  "id" serial PRIMARY KEY,
  "user_id" integer NOT NULL REFERENCES "users" ("id"),
  "method" "payout_method" NOT NULL,
  "status" "payout_status" NOT NULL DEFAULT 'queued',
  "amount" numeric(14, 2) NOT NULL,
  "destination_masked" text NOT NULL,
  "provider_ref" text,
  "risk_note" text,
  "created_at" timestamp NOT NULL DEFAULT now(),
  "updated_at" timestamp NOT NULL DEFAULT now()
);

CREATE INDEX "idx_payout_requests_user_status" ON "payout_requests" ("user_id", "status");
CREATE INDEX "idx_payout_requests_created_at" ON "payout_requests" ("created_at");

CREATE TYPE "risk_flag_severity" AS ENUM ('low', 'medium', 'high', 'critical');
CREATE TYPE "risk_flag_status" AS ENUM ('open', 'reviewing', 'resolved', 'dismissed');

CREATE TABLE "risk_flags" (
  "id" serial PRIMARY KEY,
  "user_id" integer NOT NULL REFERENCES "users" ("id"),
  "trade_id" integer REFERENCES "trades" ("id"),
  "reason_code" text NOT NULL,
  "severity" "risk_flag_severity" NOT NULL DEFAULT 'medium',
  "status" "risk_flag_status" NOT NULL DEFAULT 'open',
  "signal_value" text,
  "created_at" timestamp NOT NULL DEFAULT now(),
  "resolved_at" timestamp
);

CREATE INDEX "idx_risk_flags_user_status" ON "risk_flags" ("user_id", "status");
CREATE INDEX "idx_risk_flags_severity" ON "risk_flags" ("severity");

CREATE TYPE "kyc_review_status" AS ENUM ('submitted', 'pending', 'approved', 'rejected');

CREATE TABLE "kyc_reviews" (
  "id" serial PRIMARY KEY,
  "user_id" integer NOT NULL REFERENCES "users" ("id"),
  "status" "kyc_review_status" NOT NULL DEFAULT 'submitted',
  "document_type" text NOT NULL,
  "document_ref" text NOT NULL,
  "review_note" text,
  "reviewed_by" text,
  "created_at" timestamp NOT NULL DEFAULT now(),
  "updated_at" timestamp NOT NULL DEFAULT now()
);

CREATE INDEX "idx_kyc_reviews_user_id" ON "kyc_reviews" ("user_id");
CREATE INDEX "idx_kyc_reviews_status" ON "kyc_reviews" ("status");

CREATE TYPE "support_ticket_status" AS ENUM (
  'open',
  'in_progress',
  'waiting_user',
  'resolved',
  'closed'
);
CREATE TYPE "support_ticket_priority" AS ENUM ('low', 'normal', 'high', 'urgent');

CREATE TABLE "support_tickets" (
  "id" serial PRIMARY KEY,
  "user_id" integer NOT NULL REFERENCES "users" ("id"),
  "subject" text NOT NULL,
  "description" text NOT NULL,
  "status" "support_ticket_status" NOT NULL DEFAULT 'open',
  "priority" "support_ticket_priority" NOT NULL DEFAULT 'normal',
  "assigned_to" text,
  "created_at" timestamp NOT NULL DEFAULT now(),
  "updated_at" timestamp NOT NULL DEFAULT now()
);

CREATE INDEX "idx_support_tickets_user_id" ON "support_tickets" ("user_id");
CREATE INDEX "idx_support_tickets_status" ON "support_tickets" ("status");

CREATE TABLE "notifications" (
  "id" serial PRIMARY KEY,
  "user_id" integer NOT NULL REFERENCES "users" ("id"),
  "channel" text NOT NULL DEFAULT 'in_app',
  "title" text NOT NULL,
  "message" text NOT NULL,
  "is_read" boolean NOT NULL DEFAULT false,
  "created_at" timestamp NOT NULL DEFAULT now(),
  "read_at" timestamp
);

CREATE INDEX "idx_notifications_user_read" ON "notifications" ("user_id", "is_read");
