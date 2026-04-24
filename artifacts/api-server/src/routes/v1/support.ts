import { Router } from "express";
import { db } from "@workspace/db";
import { supportTicketsTable } from "@workspace/db/schema";
import { desc, eq } from "drizzle-orm";
import { requireAuth } from "../../middleware/auth.js";
import { ValidationError } from "../../core/errors.js";
import { defaultRateLimit, strictRateLimit } from "../../middleware/rate-limit.js";

const router = Router();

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
