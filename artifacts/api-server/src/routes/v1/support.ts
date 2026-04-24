import { Router } from "express";
import { db } from "@workspace/db";
import { supportTicketsTable } from "@workspace/db/schema";
import { desc, eq } from "drizzle-orm";
import { requireAuth } from "../../middleware/auth.js";
import { ValidationError } from "../../core/errors.js";
import { defaultRateLimit, strictRateLimit } from "../../middleware/rate-limit.js";
import { notificationService } from "../../modules/notifications/notification.service.js";

const router = Router();

const FAQ = [
  {
    id: "trade-stuck",
    question: "My trade is pending for too long. What should I do?",
    answer:
      "Open a support ticket with your trade ID. Our team will inspect queue logs and Steam offer status.",
  },
  {
    id: "cashout-kyc",
    question: "Why is cashout blocked?",
    answer:
      "Cashout requires verified KYC, verified email, and if enabled a valid 2FA challenge code.",
  },
  {
    id: "inventory-sync",
    question: "Why are my items missing after sync?",
    answer:
      "Ensure your Steam inventory visibility is Public and retry the sync with refresh enabled.",
  },
];

router.get("/faq", defaultRateLimit, (_req, res) => {
  res.json({ faq: FAQ });
});

router.get("/tickets", requireAuth, defaultRateLimit, async (req, res, next) => {
  try {
    const tickets = await db.query.supportTicketsTable.findMany({
      where: eq(supportTicketsTable.userId, req.user!.userId),
      orderBy: [desc(supportTicketsTable.createdAt)],
      limit: 100,
    });
    res.json({
      tickets: tickets.map((t) => ({
        id: t.id,
        subject: t.subject,
        description: t.description,
        status: t.status,
        priority: t.priority,
        assignedTo: t.assignedTo,
        createdAt: t.createdAt.toISOString(),
        updatedAt: t.updatedAt.toISOString(),
      })),
    });
  } catch (err) {
    next(err);
  }
});

router.post("/tickets", requireAuth, strictRateLimit, async (req, res, next) => {
  try {
    const body = req.body as Record<string, unknown>;
    const subject = typeof body.subject === "string" ? body.subject.trim() : "";
    const description =
      typeof body.description === "string" ? body.description.trim() : "";
    const priority = body.priority;

    if (!subject || !description) {
      throw new ValidationError("subject and description are required");
    }

    const [ticket] = await db
      .insert(supportTicketsTable)
      .values({
        userId: req.user!.userId,
        subject,
        description,
        priority:
          priority === "low" || priority === "normal" || priority === "high" || priority === "urgent"
            ? priority
            : "normal",
      })
      .returning();
    await notificationService.notify({
      userId: req.user!.userId,
      title: "Support ticket created",
      message: `Ticket #${ticket!.id} received. We sent an automatic response.`,
    });
    await notificationService.notifyEmail({
      userId: req.user!.userId,
      title: "Support request received",
      message: `Ticket #${ticket!.id} is now in queue. A support agent will reply soon.`,
    });

    res.status(201).json({
      id: ticket!.id,
      subject: ticket!.subject,
      description: ticket!.description,
      status: ticket!.status,
      priority: ticket!.priority,
      assignedTo: ticket!.assignedTo,
      createdAt: ticket!.createdAt.toISOString(),
      updatedAt: ticket!.updatedAt.toISOString(),
    });
  } catch (err) {
    next(err);
  }
});

export default router;
