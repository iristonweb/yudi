import {
  pgTable,
  serial,
  integer,
  text,
  timestamp,
  pgEnum,
  index,
} from "drizzle-orm/pg-core";
import { createInsertSchema, createSelectSchema } from "drizzle-zod";
import { z } from "zod/v4";
import { usersTable } from "./users.js";
import { tradesTable } from "./trades.js";

export const riskFlagSeverityEnum = pgEnum("risk_flag_severity", [
  "low",
  "medium",
  "high",
  "critical",
]);

export const riskFlagStatusEnum = pgEnum("risk_flag_status", [
  "open",
  "reviewing",
  "resolved",
  "dismissed",
]);

export const riskFlagsTable = pgTable(
  "risk_flags",
  {
    id: serial("id").primaryKey(),
    userId: integer("user_id")
      .notNull()
      .references(() => usersTable.id),
    tradeId: integer("trade_id").references(() => tradesTable.id),
    reasonCode: text("reason_code").notNull(),
    severity: riskFlagSeverityEnum("severity").notNull().default("medium"),
    status: riskFlagStatusEnum("status").notNull().default("open"),
    signalValue: text("signal_value"),
    createdAt: timestamp("created_at").notNull().defaultNow(),
    resolvedAt: timestamp("resolved_at"),
  },
  (t) => ({
    userStatusIdx: index("idx_risk_flags_user_status").on(t.userId, t.status),
    severityIdx: index("idx_risk_flags_severity").on(t.severity),
  }),
);

export const insertRiskFlagSchema = createInsertSchema(riskFlagsTable).omit({
  id: true,
  createdAt: true,
  resolvedAt: true,
});

export const selectRiskFlagSchema = createSelectSchema(riskFlagsTable);

export type InsertRiskFlag = z.infer<typeof insertRiskFlagSchema>;
export type RiskFlag = typeof riskFlagsTable.$inferSelect;
