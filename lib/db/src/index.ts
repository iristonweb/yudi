import { drizzle } from "drizzle-orm/node-postgres";
import type { NodePgDatabase } from "drizzle-orm/node-postgres";
import pg from "pg";
import * as schema from "./schema/index.js";

const { Pool } = pg;

type Db = NodePgDatabase<typeof schema>;

let poolInstance: pg.Pool | undefined;
let dbInstance: Db | undefined;

function ensurePool(): pg.Pool {
  if (!poolInstance) {
    const url = process.env["DATABASE_URL"];
    if (!url) {
      throw new Error(
        "DATABASE_URL must be set. Did you forget to provision a database?",
      );
    }
    poolInstance = new Pool({ connectionString: url });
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
