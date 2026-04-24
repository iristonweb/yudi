import { db } from "@workspace/db";
import { notificationsTable } from "@workspace/db/schema";
import { logger } from "../../lib/logger.js";

interface NotifyInput {
  userId: number;
  title: string;
  message: string;
  channel?: "in_app" | "email" | "system";
}

class NotificationService {
  async notify(input: NotifyInput): Promise<void> {
    await db.insert(notificationsTable).values({
      userId: input.userId,
      channel: input.channel ?? "in_app",
      title: input.title,
      message: input.message,
    });
  }

  async notifyEmail(input: Omit<NotifyInput, "channel"> & { to?: string }): Promise<void> {
    await this.notify({ ...input, channel: "email" });
    logger.info(
      {
        userId: input.userId,
        to: input.to ?? null,
        title: input.title,
      },
      "Email notification queued",
    );
  }
}

export const notificationService = new NotificationService();
