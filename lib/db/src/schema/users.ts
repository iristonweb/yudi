import {
  pgTable,
  text,
  serial,
  timestamp,
  integer,
  numeric,
  boolean,
  pgEnum,
} from "drizzle-orm/pg-core";
import { createInsertSchema, createSelectSchema } from "drizzle-zod";
import { z } from "zod/v4";

export const kycStatusEnum = pgEnum("kyc_status", [
  "none",
  "pending",
  "verified",
  "rejected",
]);

export const usersTable = pgTable("users", {
  id: serial("id").primaryKey(),
  steamId: text("steam_id").notNull().unique(),
  displayName: text("display_name").notNull(),
  avatarUrl: text("avatar_url"),
  email: text("email"),
  emailVerified: boolean("email_verified").notNull().default(false),
  trustScore: integer("trust_score").notNull().default(50),
  tradeUrl: text("trade_url"),
  kycStatus: kycStatusEnum("kyc_status").notNull().default("none"),
  twoFactorEnabled: boolean("two_factor_enabled").notNull().default(false),
  isActive: boolean("is_active").notNull().default(true),
  dailyWithdrawLimit: numeric("daily_withdraw_limit", {
    precision: 12,
    scale: 2,
  })
    .notNull()
    .default("500.00"),
  createdAt: timestamp("created_at").notNull().defaultNow(),
  updatedAt: timestamp("updated_at").notNull().defaultNow(),
});

export const insertUserSchema = createInsertSchema(usersTable).omit({
  id: true,
  createdAt: true,
  updatedAt: true,
});

export const selectUserSchema = createSelectSchema(usersTable);

export type InsertUser = z.infer<typeof insertUserSchema>;
export type User = typeof usersTable.$inferSelect;
