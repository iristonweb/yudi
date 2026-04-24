import { Router, type IRouter } from "express";
import { db } from "@workspace/db";
import { sql } from "drizzle-orm";
import { logger } from "../lib/logger.js";

const router: IRouter = Router();
const exposeDiagnosticDetails = process.env.NODE_ENV !== "production";

router.get("/healthz", (_req, res) => {
  res.json({ status: "ok" });
});

router.get("/readyz", async (_req, res) => {
  try {
    await db.execute(sql`select 1`);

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
        and table_name in (${sql.join(requiredTables.map((table) => sql`${table}`), sql`,`)})
    `);
    const existingTables = new Set(
      (tableRows.rows as Array<{ table_name: string }>).map((row) => row.table_name),
    );
    const missingTables = requiredTables.filter((table) => !existingTables.has(table));
    if (missingTables.length > 0) {
      const payload: {
        status: "not_ready";
        code: "DB_SCHEMA_MISMATCH";
        missingTables?: readonly string[];
      } = {
        status: "not_ready",
        code: "DB_SCHEMA_MISMATCH",
      };
      if (exposeDiagnosticDetails) {
        payload.missingTables = missingTables;
      }
      res.status(503).json(payload);
      return;
    }

    const requiredItemColumns = ["pattern_index", "stickers"] as const;
    const columnRows = await db.execute(sql`
      select column_name
      from information_schema.columns
      where table_schema = 'public'
        and table_name = 'items'
        and column_name in (${sql.join(
          requiredItemColumns.map((column) => sql`${column}`),
          sql`,`,
        )})
    `);
    const existingColumns = new Set(
      (columnRows.rows as Array<{ column_name: string }>).map((row) => row.column_name),
    );
    const missingColumns = requiredItemColumns.filter(
      (column) => !existingColumns.has(column),
    );
    if (missingColumns.length > 0) {
      const payload: {
        status: "not_ready";
        code: "DB_SCHEMA_MISMATCH";
        missingColumns?: string[];
      } = {
        status: "not_ready",
        code: "DB_SCHEMA_MISMATCH",
      };
      if (exposeDiagnosticDetails) {
        payload.missingColumns = missingColumns.map((column) => `items.${column}`);
      }
      res.status(503).json(payload);
      return;
    }

    const grantsRows = await db.execute(sql`
      select
        has_table_privilege(current_user, 'public.wallet_accounts', 'SELECT') as wallet_accounts_select,
        has_table_privilege(current_user, 'public.wallet_accounts', 'INSERT') as wallet_accounts_insert,
        has_table_privilege(current_user, 'public.wallet_accounts', 'UPDATE') as wallet_accounts_update,
        has_table_privilege(current_user, 'public.wallet_ledger_entries', 'SELECT') as wallet_ledger_select,
        has_table_privilege(current_user, 'public.wallet_ledger_entries', 'INSERT') as wallet_ledger_insert
    `);
    const grants = (grantsRows.rows[0] ??
      {}) as Record<string, boolean | string | number | null>;
    const missingPrivileges = Object.entries(grants)
      .filter(([, value]) => value !== true)
      .map(([key]) => key);
    if (missingPrivileges.length > 0) {
      const payload: {
        status: "not_ready";
        code: "DB_PERMISSION_MISMATCH";
        missingPrivileges?: string[];
      } = {
        status: "not_ready",
        code: "DB_PERMISSION_MISMATCH",
      };
      if (exposeDiagnosticDetails) {
        payload.missingPrivileges = missingPrivileges;
      }
      res.status(503).json(payload);
      return;
    }

    res.json({ status: "ready" });
  } catch (err) {
    logger.error({ err }, "Readiness check failed");
    res.status(503).json({
      status: "not_ready",
      code: "DB_UNAVAILABLE",
    });
  }
});

export default router;
