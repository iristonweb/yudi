-- Full Postgres schema for YUDI API (auth, marketplace items, trades, pricing audit, withdrawals).
-- Source of truth: lib/db/src/schema/*.ts — keep in sync with Drizzle.
--
-- Apply:
--   A) From repo root: DATABASE_URL in .env → `pnpm db:push` (recommended; diffs against existing DB)
--   B) New empty DB only: run this file in Neon/Supabase SQL editor (then use db:push for future changes)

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
