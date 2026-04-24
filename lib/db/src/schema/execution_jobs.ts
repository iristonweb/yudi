import {
  pgTable,
  serial,
  text,
  integer,
  timestamp,
  pgEnum,
  jsonb,
  index,
} from "drizzle-orm/pg-core";
import { createInsertSchema, createSelectSchema } from "drizzle-zod";
import { z } from "zod/v4";
import { tradesTable } from "./trades.js";
import { withdrawRequestsTable } from "./withdraw_requests.js";

export const executionJobTypeEnum = pgEnum("execution_job_type", [
  "trade_execution",
  "withdrawal_execution",
]);

export const executionJobStatusEnum = pgEnum("execution_job_status", [
  "queued",
  "processing",
  "succeeded",
  "failed",
  "dead_letter",
]);

export const executionJobsTable = pgTable(
  "execution_jobs",
  {
    id: serial("id").primaryKey(),
    jobType: executionJobTypeEnum("job_type").notNull(),
    status: executionJobStatusEnum("status").notNull().default("queued"),
    tradeId: integer("trade_id").references(() => tradesTable.id),
    withdrawalId: integer("withdrawal_id").references(() => withdrawRequestsTable.id),
    dedupeKey: text("dedupe_key").notNull().unique(),
    attempts: integer("attempts").notNull().default(0),
    maxAttempts: integer("max_attempts").notNull().default(5),
    lastError: text("last_error"),
    nextRunAt: timestamp("next_run_at").notNull().defaultNow(),
    payload: jsonb("payload"),
    createdAt: timestamp("created_at").notNull().defaultNow(),
    updatedAt: timestamp("updated_at").notNull().defaultNow(),
  },
  (t) => ({
    statusNextRunIdx: index("idx_execution_jobs_status_next_run").on(
      t.status,
      t.nextRunAt,
    ),
    tradeIdx: index("idx_execution_jobs_trade_id").on(t.tradeId),
    withdrawalIdx: index("idx_execution_jobs_withdrawal_id").on(t.withdrawalId),
  }),
);

export const insertExecutionJobSchema = createInsertSchema(executionJobsTable).omit({
  id: true,
  createdAt: true,
  updatedAt: true,
});

export const selectExecutionJobSchema = createSelectSchema(executionJobsTable);

export type InsertExecutionJob = z.infer<typeof insertExecutionJobSchema>;
export type ExecutionJob = typeof executionJobsTable.$inferSelect;
