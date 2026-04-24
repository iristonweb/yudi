/**
 * Verifies DB readiness for wallet/seller/listings runtime.
 * Usage (repo root): pnpm run db:check
 *
 * Optional:
 * - CHECK_USER_ID=123 pnpm run db:check   // validates user row and wallet bootstrap state
 *
 * Loads repo-root `.env` then `.env.vercel` (override) without extra deps.
 */
import { existsSync, readFileSync } from "node:fs";
import { resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { sql } from "drizzle-orm";

const here = fileURLToPath(new URL(".", import.meta.url));
const repoRoot = resolve(here, "../..");

function applyEnvFile(filePath: string): void {
  if (!existsSync(filePath)) return;
  for (const line of readFileSync(filePath, "utf8").split("\n")) {
    const trimmed = line.trim();
    if (!trimmed || trimmed.startsWith("#")) continue;
    const eq = trimmed.indexOf("=");
    if (eq === -1) continue;
    const key = trimmed.slice(0, eq).trim();
    let val = trimmed.slice(eq + 1).trim();
    if (
      (val.startsWith('"') && val.endsWith('"')) ||
      (val.startsWith("'") && val.endsWith("'"))
    ) {
      val = val.slice(1, -1);
    }
    // Respect explicitly provided env vars (e.g. DATABASE_URL in shell/CI).
    // .env/.env.vercel should only fill missing values.
    if (!process.env[key]?.trim()) {
      process.env[key] = val;
    }
  }
}

applyEnvFile(resolve(repoRoot, ".env"));
applyEnvFile(resolve(repoRoot, ".env.vercel"));

if (!process.env.DATABASE_URL?.trim()) {
  console.error(
    "DATABASE_URL missing. Set in .env or .env.vercel (Vercel Production copy).",
  );
  process.exit(1);
}

const { db } = await import("@workspace/db");

const requiredTables = [
  "users",
  "items",
  "wallet_accounts",
  "wallet_ledger_entries",
  "payout_requests",
] as const;

const tableRows = await db.execute(sql`
  select table_name
  from information_schema.tables
  where table_schema = 'public'
    and table_name in (${sql.join(requiredTables.map((t) => sql`${t}`), sql`,`)})
`);

const existingTables = new Set(
  (tableRows.rows as Array<{ table_name: string }>).map((row) => row.table_name),
);
const missingTables = requiredTables.filter((table) => !existingTables.has(table));

if (missingTables.length > 0) {
  console.error("MISSING tables:", missingTables.join(", "));
  console.error("From repo root run: pnpm db:push");
  process.exit(1);
}

const requiredItemColumns = ["pattern_index", "stickers"] as const;
const itemColumnRows = await db.execute(sql`
  select column_name
  from information_schema.columns
  where table_schema = 'public'
    and table_name = 'items'
    and column_name in (${sql.join(requiredItemColumns.map((c) => sql`${c}`), sql`,`)})
`);

const existingItemColumns = new Set(
  (itemColumnRows.rows as Array<{ column_name: string }>).map((row) => row.column_name),
);
const missingItemColumns = requiredItemColumns.filter(
  (column) => !existingItemColumns.has(column),
);

if (missingItemColumns.length > 0) {
  console.error(
    "MISSING columns:",
    missingItemColumns.map((column) => `items.${column}`).join(", "),
  );
  console.error("From repo root run: pnpm db:push");
  process.exit(1);
}

const requiredEnums = [
  "wallet_account_type",
  "wallet_currency",
  "wallet_ledger_direction",
  "wallet_ledger_kind",
  "payout_method",
  "payout_status",
] as const;
const enumRows = await db.execute(sql`
  select typname
  from pg_type
  where typnamespace = 'public'::regnamespace
    and typname in (${sql.join(requiredEnums.map((e) => sql`${e}`), sql`,`)})
`);
const existingEnums = new Set(
  (enumRows.rows as Array<{ typname: string }>).map((row) => row.typname),
);
const missingEnums = requiredEnums.filter((name) => !existingEnums.has(name));
if (missingEnums.length > 0) {
  console.error("MISSING enum types:", missingEnums.join(", "));
  console.error("From repo root run: pnpm db:push");
  process.exit(1);
}

const grantsRows = await db.execute(sql`
  select
    has_table_privilege(current_user, 'public.wallet_accounts', 'SELECT') as wallet_accounts_select,
    has_table_privilege(current_user, 'public.wallet_accounts', 'INSERT') as wallet_accounts_insert,
    has_table_privilege(current_user, 'public.wallet_accounts', 'UPDATE') as wallet_accounts_update,
    has_table_privilege(current_user, 'public.wallet_ledger_entries', 'SELECT') as wallet_ledger_select,
    has_table_privilege(current_user, 'public.wallet_ledger_entries', 'INSERT') as wallet_ledger_insert,
    has_table_privilege(current_user, 'public.payout_requests', 'SELECT') as payout_requests_select,
    has_table_privilege(current_user, 'public.payout_requests', 'INSERT') as payout_requests_insert
`);
const grants = (grantsRows.rows[0] ?? {}) as Record<string, boolean | null>;
const missingPrivileges = Object.entries(grants)
  .filter(([, value]) => value !== true)
  .map(([key]) => key);
if (missingPrivileges.length > 0) {
  console.error("MISSING privileges for current_user:", missingPrivileges.join(", "));
  process.exit(1);
}

const checkUserIdRaw = process.env.CHECK_USER_ID?.trim();
if (checkUserIdRaw) {
  const checkUserId = Number(checkUserIdRaw);
  if (!Number.isInteger(checkUserId) || checkUserId <= 0) {
    console.error("CHECK_USER_ID must be a positive integer");
    process.exit(1);
  }

  const userRows = await db.execute(sql`
    select id
    from public.users
    where id = ${checkUserId}
    limit 1
  `);
  const hasUser = (userRows.rows as Array<{ id: number }>).length > 0;
  if (!hasUser) {
    console.error(`User ${checkUserId} is missing in public.users`);
    process.exit(1);
  }

  const walletRows = await db.execute(sql`
    select id, account_type, currency
    from public.wallet_accounts
    where user_id = ${checkUserId}
    order by created_at desc
    limit 10
  `);
  const hasWalletMainUsd = (walletRows.rows as Array<{ account_type: string; currency: string }>)
    .some((row) => row.account_type === "main" && row.currency === "USD");
  if (!hasWalletMainUsd) {
    console.warn(
      `User ${checkUserId} exists, but has no main/USD wallet account (it will be created on first wallet GET if role has INSERT permission).`,
    );
  }
}

console.log("OK: DB schema/columns/enums/privileges are compatible with wallet + seller flows.");
console.log(
  "If production API still returns 500, verify Vercel Production DATABASE_URL matches the one tested here.",
);
