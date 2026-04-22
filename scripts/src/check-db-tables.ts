/**
 * Verifies `users` and `items` exist for the DATABASE_URL used by drizzle (same as db:push).
 * Usage (repo root): pnpm run db:check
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

const rows = await db.execute(sql`
  select table_name
  from information_schema.tables
  where table_schema = 'public' and table_name in ('users', 'items')
`);

const names = new Set(
  (rows.rows as { table_name: string }[]).map((r) => r.table_name),
);
const required = ["users", "items"] as const;
const missing = required.filter((t) => !names.has(t));

if (missing.length > 0) {
  console.error("MISSING tables:", missing.join(", "));
  console.error("From repo root run: pnpm db:push");
  process.exit(1);
}

console.log("OK: public.users and public.items exist for this DATABASE_URL.");
console.log(
  "If Vercel still returns DrizzleQueryError, Production DATABASE_URL there must differ — paste it into .env.vercel and run pnpm db:check again.",
);
