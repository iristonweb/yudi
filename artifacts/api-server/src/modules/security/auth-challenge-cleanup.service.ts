import { db } from "@workspace/db";
import { authChallengesTable } from "@workspace/db/schema";
import { and, eq, inArray, lte } from "drizzle-orm";

export class AuthChallengeCleanupService {
  async expirePendingChallenges(limit = 200): Promise<number> {
    const now = new Date();
    const expired = await db.query.authChallengesTable.findMany({
      where: and(
        eq(authChallengesTable.status, "pending"),
        lte(authChallengesTable.expiresAt, now),
      ),
      limit: Math.min(Math.max(limit, 1), 1000),
    });
    if (expired.length === 0) return 0;

    const ids = expired.map((row) => row.id);
    await db
      .update(authChallengesTable)
      .set({
        status: "expired",
        updatedAt: now,
      })
      .where(
        and(
          inArray(authChallengesTable.id, ids),
          eq(authChallengesTable.status, "pending"),
        ),
      );
    return ids.length;
  }
}

export const authChallengeCleanupService = new AuthChallengeCleanupService();
