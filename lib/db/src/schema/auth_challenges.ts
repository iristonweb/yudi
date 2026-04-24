import {
  pgEnum,
  pgTable,
  serial,
  integer,
  text,
  timestamp,
  index,
} from "drizzle-orm/pg-core";
import { createInsertSchema, createSelectSchema } from "drizzle-zod";
import { z } from "zod/v4";
import { usersTable } from "./users.js";

export const authChallengeTypeEnum = pgEnum("auth_challenge_type", [
  "email_verification",
  "two_factor",
]);

export const authChallengeStatusEnum = pgEnum("auth_challenge_status", [
  "pending",
  "verified",
  "expired",
  "revoked",
]);

export const authChallengesTable = pgTable(
  "auth_challenges",
  {
    id: serial("id").primaryKey(),
    userId: integer("user_id")
      .notNull()
      .references(() => usersTable.id),
    challengeType: authChallengeTypeEnum("challenge_type").notNull(),
    target: text("target"),
    codeHash: text("code_hash").notNull(),
    status: authChallengeStatusEnum("status").notNull().default("pending"),
    expiresAt: timestamp("expires_at").notNull(),
    createdAt: timestamp("created_at").notNull().defaultNow(),
    updatedAt: timestamp("updated_at").notNull().defaultNow(),
  },
  (t) => ({
    userTypeStatusIdx: index("idx_auth_challenge_user_type_status").on(
      t.userId,
      t.challengeType,
      t.status,
    ),
    expiresAtIdx: index("idx_auth_challenge_expires_at").on(t.expiresAt),
  }),
);

export const insertAuthChallengeSchema = createInsertSchema(authChallengesTable).omit({
  id: true,
  createdAt: true,
  updatedAt: true,
});

export const selectAuthChallengeSchema = createSelectSchema(authChallengesTable);

export type InsertAuthChallenge = z.infer<typeof insertAuthChallengeSchema>;
export type AuthChallenge = typeof authChallengesTable.$inferSelect;
