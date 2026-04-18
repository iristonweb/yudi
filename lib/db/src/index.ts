import { drizzle } from "drizzle-orm/node-postgres";
import type { NodePgDatabase } from "drizzle-orm/node-postgres";
import pg from "pg";
import type { PoolConfig } from "pg";
import * as schema from "./schema/index.js";

const { Pool } = pg;

type Db = NodePgDatabase<typeof schema>;

let poolInstance: pg.Pool | undefined;
let dbInstance: Db | undefined;

function isLocalPostgresHost(hostname: string): boolean {
  return (
    hostname === "localhost" ||
    hostname === "127.0.0.1" ||
    hostname === "::1"
  );
}

/** TLS for hosted Postgres (Neon, Supabase, etc.) on serverless — pg does not always infer from URL alone. */
function poolConfigFromConnectionString(url: string): PoolConfig {
  const config: PoolConfig = { connectionString: url };
  if (process.env["DATABASE_SSL_REJECT_UNAUTHORIZED"] === "false") {
    config.ssl = { rejectUnauthorized: false };
  } else {
    try {
      const u = new URL(url);
      const mode = u.searchParams.get("sslmode");
      if (
        mode === "require" ||
        mode === "verify-full" ||
        mode === "verify-ca"
      ) {
        config.ssl = { rejectUnauthorized: true };
      } else if (mode === "disable") {
        /* leave ssl unset */
      } else if (
        /\.neon\.tech$/i.test(u.hostname) ||
        /supabase\.co$/i.test(u.hostname) ||
        /\.pooler\.supabase\.com$/i.test(u.hostname) ||
        /\.postgres\.vercel-storage\.com$/i.test(u.hostname)
      ) {
        config.ssl = { rejectUnauthorized: true };
      } else if (!isLocalPostgresHost(u.hostname)) {
        /** Remote DB without explicit sslmode — require TLS (common for Vercel/Neon/Render). */
        config.ssl = { rejectUnauthorized: true };
      }
    } catch {
      // ignore invalid URL
    }
  }
  if (process.env["VERCEL"] === "1") {
    config.max = 1;
    config.connectionTimeoutMillis = 15_000;
  }
  return config;
}

function ensurePool(): pg.Pool {
  if (!poolInstance) {
    const url = process.env["DATABASE_URL"];
    if (!url) {
      throw new Error(
        "DATABASE_URL must be set. Did you forget to provision a database?",
      );
    }
    poolInstance = new Pool(poolConfigFromConnectionString(url));
  }
  return poolInstance;
}

function ensureDb(): Db {
  if (!dbInstance) {
    dbInstance = drizzle(ensurePool(), { schema });
  }
  return dbInstance;
}

/** Lazy pool — import does not throw; first use requires DATABASE_URL. */
export const pool = new Proxy({} as pg.Pool, {
  get(_target, prop, receiver) {
    const p = ensurePool();
    const value = Reflect.get(p, prop, receiver);
    return typeof value === "function" ? (value as () => unknown).bind(p) : value;
  },
});

/** Lazy drizzle client — import does not throw; first use requires DATABASE_URL. */
export const db = new Proxy({} as Db, {
  get(_target, prop, receiver) {
    const d = ensureDb();
    const value = Reflect.get(d, prop, receiver);
    return typeof value === "function" ? (value as () => unknown).bind(d) : value;
  },
});

export * from "./schema/index.js";
