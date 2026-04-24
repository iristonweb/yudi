import { createHash, randomInt, timingSafeEqual } from "node:crypto";
import { db } from "@workspace/db";
import { authChallengesTable } from "@workspace/db/schema";
import { and, desc, eq } from "drizzle-orm";

function hashCode(code: string): string {
  const secret = process.env.SESSION_SECRET ?? "development-secret";
  return createHash("sha256").update(`${secret}:${code}`).digest("hex");
}

function safeEqualHex(left: string, right: string): boolean {
  const a = Buffer.from(left, "hex");
  const b = Buffer.from(right, "hex");
  if (a.length !== b.length) return false;
  return timingSafeEqual(a, b);
}

class EmailVerificationService {
  private readonly ttlMs = 10 * 60_000;

  async requestCode(userId: number, email: string): Promise<{ code: string; expiresAt: number }> {
    const code = String(randomInt(100000, 999999));
    const expiresAt = Date.now() + this.ttlMs;
    await db
      .update(authChallengesTable)
      .set({ status: "revoked", updatedAt: new Date() })
      .where(
        and(
          eq(authChallengesTable.userId, userId),
          eq(authChallengesTable.challengeType, "email_verification"),
          eq(authChallengesTable.status, "pending"),
        ),
      );
    await db.insert(authChallengesTable).values({
      userId,
      challengeType: "email_verification",
      target: email.toLowerCase(),
      codeHash: hashCode(code),
      status: "pending",
      expiresAt: new Date(expiresAt),
    });
    return { code, expiresAt };
  }

  async verifyCode(userId: number, email: string, code: string): Promise<boolean> {
    const pending = await db.query.authChallengesTable.findFirst({
      where: and(
        eq(authChallengesTable.userId, userId),
        eq(authChallengesTable.challengeType, "email_verification"),
        eq(authChallengesTable.status, "pending"),
      ),
      orderBy: [desc(authChallengesTable.createdAt)],
    });
    if (!pending) return false;
    const now = new Date();
    if (pending.expiresAt < now) {
      await db
        .update(authChallengesTable)
        .set({ status: "expired", updatedAt: now })
        .where(eq(authChallengesTable.id, pending.id));
      return false;
    }
    if ((pending.target ?? "").toLowerCase() !== email.toLowerCase()) return false;
    const expectedHash = hashCode(code.trim());
    if (!safeEqualHex(expectedHash, pending.codeHash)) return false;
    await db
      .update(authChallengesTable)
      .set({ status: "verified", updatedAt: now })
      .where(eq(authChallengesTable.id, pending.id));
    return true;
  }
}

export const emailVerificationService = new EmailVerificationService();
