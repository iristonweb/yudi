import { URL } from "node:url";

function hasValue(value: string | undefined): boolean {
  return Boolean(value && value.trim().length > 0);
}

function isEnabled(value: string | undefined): boolean {
  if (!value) return false;
  const normalized = value.trim().toLowerCase();
  return normalized === "1" || normalized === "true";
}

function assertUrlLike(name: string, value: string | undefined): void {
  if (!hasValue(value)) {
    throw new Error(`${name} is required`);
  }
  try {
    const parsed = new URL(value as string);
    if (!/^https?:$/.test(parsed.protocol)) {
      throw new Error(`${name} must start with http:// or https://`);
    }
  } catch (err) {
    throw new Error(
      `${name} must be a valid absolute URL (${err instanceof Error ? err.message : String(err)})`,
    );
  }
}

function assertProductionDatabaseUrl(value: string | undefined): void {
  if (!hasValue(value)) {
    throw new Error("DATABASE_URL is required");
  }
  let parsed: URL;
  try {
    parsed = new URL(value as string);
  } catch (err) {
    throw new Error(
      `DATABASE_URL must be a valid URL (${err instanceof Error ? err.message : String(err)})`,
    );
  }
  const hostname = parsed.hostname.toLowerCase();
  if (hostname === "localhost" || hostname === "127.0.0.1" || hostname === "::1") {
    console.warn(
      "[env] DATABASE_URL points to localhost in production; deployment may boot but DB will be unreachable from Vercel until this is corrected.",
    );
  }
}

function assertAdminUserIds(raw: string | undefined): void {
  if (!hasValue(raw)) {
    throw new Error(
      "ADMIN_USER_IDS is required in production (comma-separated positive user IDs)",
    );
  }
  const parsed = (raw ?? "")
    .split(",")
    .map((part) => parseInt(part.trim(), 10))
    .filter((id) => Number.isInteger(id) && id > 0);
  if (parsed.length === 0) {
    throw new Error(
      "ADMIN_USER_IDS must include at least one positive integer user ID",
    );
  }
}

export function validateCriticalEnv(): void {
  if (process.env.NODE_ENV === "test") return;
  const mustValidate =
    process.env.NODE_ENV === "production" ||
    isEnabled(process.env.STRICT_ENV_VALIDATION);

  if (!mustValidate) return;

  if (!hasValue(process.env.SESSION_SECRET)) {
    throw new Error("SESSION_SECRET is required");
  }
  if ((process.env.SESSION_SECRET?.trim().length ?? 0) < 32) {
    throw new Error("SESSION_SECRET must be at least 32 characters");
  }

  assertUrlLike("FRONTEND_URL", process.env.FRONTEND_URL);

  // Optional but recommended in production: pins the stable public API origin
  // used for Steam OpenID return_to (per-deployment hostnames break signature checks).
  if (hasValue(process.env.API_PUBLIC_URL)) {
    assertUrlLike("API_PUBLIC_URL", process.env.API_PUBLIC_URL);
  }

  assertProductionDatabaseUrl(process.env.DATABASE_URL);
  assertAdminUserIds(process.env.ADMIN_USER_IDS);

  const allowInMemoryRateLimit = isEnabled(process.env.ALLOW_IN_MEMORY_RATE_LIMIT);
  if (!allowInMemoryRateLimit) {
    if (!hasValue(process.env.KV_REST_API_URL) || !hasValue(process.env.KV_REST_API_TOKEN)) {
      throw new Error(
        "KV_REST_API_URL and KV_REST_API_TOKEN are required in production (set ALLOW_IN_MEMORY_RATE_LIMIT=true only for emergency fallback)",
      );
    }
  }

  // Optional: unlocks the scheduled cron sweep (expire stale trades, refunds,
  // overdue-withdrawal release). Without it the endpoint stays closed and only
  // the admin sweeper + per-user lazy sweeps run.
  if (!hasValue(process.env.CRON_SECRET)) {
    console.warn(
      "[env] CRON_SECRET is not configured; the /api/cron/sweep endpoint stays closed in production.",
    );
  }
}
