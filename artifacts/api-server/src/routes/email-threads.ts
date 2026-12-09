/**
 * Protected email-thread CRUD routes (require admin session).
 * The public inbound webhook lives in email-threads-inbound.ts.
 */
import { Router } from "express";
import { and, eq, ne, notInArray, desc } from "drizzle-orm";
import { db, emailThreadsTable, companiesTable } from "@workspace/db";
import {
  ListEmailThreadsResponse,
  ListEmailThreadsQueryParams,
  GetEmailThreadResponse,
  UpdateEmailThreadBody,
  UpdateEmailThreadResponse,
  ApproveEmailThreadResponse,
  ApproveEmailThreadBody,
  DismissEmailThreadResponse,
  DeleteEmailThreadParams,
  GetEmailThreadParams,
  UpdateEmailThreadParams,
  ApproveEmailThreadParams,
  DismissEmailThreadParams,
  GetEmailSettingsResponse,
  UpdateEmailSettingsBody,
  UpdateEmailSettingsResponse,
  CreateEmailThreadBody,
  CreateEmailThreadResponse,
} from "@workspace/api-zod";
import { draftAiReply } from "./email-threads-inbound";
import { createAndSendDeliveryAttempt, DeliveryConflictError, getResendReadiness, validateSingleEmail } from "../lib/document-delivery";

const router = Router();

function mapThread(t: typeof emailThreadsTable.$inferSelect) {
  return {
    ...t,
    createdAt: t.createdAt.toISOString(),
  };
}

async function getOrCreateCompany() {
  const rows = await db.select().from(companiesTable).limit(1);
  if (rows.length > 0) return rows[0];
  const [created] = await db
    .insert(companiesTable)
    .values({ name: "Parsley Electrical Ltd", phone: "", timezone: "Europe/London" })
    .returning();
  return created;
}

// ─── Settings ─────────────────────────────────────────────────────────────────

router.get("/email-threads/settings", async (req, res): Promise<void> => {
  const company = await getOrCreateCompany();
  const readiness = getResendReadiness();
  const inboundUrl = process.env.REPLIT_DEV_DOMAIN
    ? `https://${process.env.REPLIT_DEV_DOMAIN}/api/email-threads/inbound`
    : `/api/email-threads/inbound`;

  res.json(
    GetEmailSettingsResponse.parse({
      autoSend: false,
      forwardingAddress: inboundUrl,
      resendConfigured: readiness.configured,
      missingSettings: readiness.missing,
      webhookConfigured: readiness.webhookConfigured,
      setupInstructions: "In Replit Secrets, set RESEND_API_KEY, RESEND_FROM_EMAIL and RESEND_WEBHOOK_SECRET. Verify your sender domain in Resend, then configure the Resend delivery webhook to this app's inbound webhook URL.",
    })
  );
});

router.patch("/email-threads/settings", async (req, res): Promise<void> => {
  const parsed = UpdateEmailSettingsBody.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: parsed.error.message });
    return;
  }
  if (parsed.data.autoSend === true) {
    res.status(409).json({ error: "Automatic replies are disabled. Review and approve each reply before sending." });
    return;
  }
  const company = await getOrCreateCompany();
  await db.update(companiesTable).set({ emailAutoSend: false }).where(eq(companiesTable.id, company.id));
  const readiness = getResendReadiness();
  const inboundUrl = process.env.REPLIT_DEV_DOMAIN
    ? `https://${process.env.REPLIT_DEV_DOMAIN}/api/email-threads/inbound`
    : `/api/email-threads/inbound`;

  res.json(
    UpdateEmailSettingsResponse.parse({
      autoSend: false,
      forwardingAddress: inboundUrl,
      resendConfigured: readiness.configured,
      missingSettings: readiness.missing,
      webhookConfigured: readiness.webhookConfigured,
      setupInstructions: "In Replit Secrets, set RESEND_API_KEY, RESEND_FROM_EMAIL and RESEND_WEBHOOK_SECRET. Verify your sender domain in Resend, then configure the Resend delivery webhook to this app's inbound webhook URL.",
    })
  );
});

// ─── Create (manual log) ───────────────────────────────────────────────────────

router.post("/email-threads", async (req, res): Promise<void> => {
  const parsed = CreateEmailThreadBody.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: parsed.error.message });
    return;
  }

  const { fromEmail, fromName = "", subject, bodyText } = parsed.data;

  // Insert the thread immediately as "pending" so it shows in the list
  // while the AI drafts the reply.
  const [row] = await db
    .insert(emailThreadsTable)
    .values({
      fromEmail,
      fromName,
      subject,
      bodyText,
      status: "pending",
    })
    .returning();

  // Draft the AI reply asynchronously — fire-and-forget so the response is fast.
  // The UI will pick up the draft on next poll/refresh.
  (async () => {
    try {
      const aiReply = await draftAiReply(subject, bodyText, fromName, fromEmail);
      await db
        .update(emailThreadsTable)
        .set({ aiReply })
        .where(eq(emailThreadsTable.id, row.id));
    } catch (err) {
      // Non-fatal: the thread exists without a draft; the contractor can still
      // write their own reply manually.
      console.error("Failed to draft AI reply for manual thread:", err);
    }
  })();

  res.status(201).json(CreateEmailThreadResponse.parse(mapThread(row)));
});

// ─── List ─────────────────────────────────────────────────────────────────────

router.get("/email-threads", async (req, res): Promise<void> => {
  const params = ListEmailThreadsQueryParams.safeParse({ status: req.query.status });
  let query = db
    .select()
    .from(emailThreadsTable)
    .orderBy(desc(emailThreadsTable.createdAt))
    .$dynamic();

  const status = (params.success ? params.data.status : undefined) ?? "all";
  if (status && status !== "all") {
    query = query.where(eq(emailThreadsTable.status, status));
  } else {
    // Never expose transient placeholder rows to the UI
    query = query.where(
      notInArray(emailThreadsTable.status, ["processing", "sending"])
    );
  }

  const rows = await query;
  res.json(ListEmailThreadsResponse.parse(rows.map(mapThread)));
});

// ─── Single thread ────────────────────────────────────────────────────────────

router.get("/email-threads/:id", async (req, res): Promise<void> => {
  const params = GetEmailThreadParams.safeParse({ id: Number(req.params.id) });
  if (!params.success) {
    res.status(400).json({ error: "Invalid id" });
    return;
  }
  const [row] = await db
    .select()
    .from(emailThreadsTable)
    .where(eq(emailThreadsTable.id, params.data.id));
  if (!row) {
    res.status(404).json({ error: "Not found" });
    return;
  }
  res.json(GetEmailThreadResponse.parse(mapThread(row)));
});

router.patch("/email-threads/:id", async (req, res): Promise<void> => {
  const params = UpdateEmailThreadParams.safeParse({ id: Number(req.params.id) });
  if (!params.success) {
    res.status(400).json({ error: "Invalid id" });
    return;
  }
  const parsed = UpdateEmailThreadBody.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: parsed.error.message });
    return;
  }
  const [row] = await db
    .update(emailThreadsTable)
    .set(parsed.data)
    .where(eq(emailThreadsTable.id, params.data.id))
    .returning();
  if (!row) {
    res.status(404).json({ error: "Not found" });
    return;
  }
  res.json(UpdateEmailThreadResponse.parse(mapThread(row)));
});

router.delete("/email-threads/:id", async (req, res): Promise<void> => {
  const params = DeleteEmailThreadParams.safeParse({ id: Number(req.params.id) });
  if (!params.success) {
    res.status(400).json({ error: "Invalid id" });
    return;
  }
  await db
    .delete(emailThreadsTable)
    .where(eq(emailThreadsTable.id, params.data.id));
  res.status(204).end();
});

// ─── Actions ──────────────────────────────────────────────────────────────────

router.post("/email-threads/:id/approve", async (req, res): Promise<void> => {
  const params = ApproveEmailThreadParams.safeParse({ id: Number(req.params.id) });
  const body = ApproveEmailThreadBody.safeParse(req.body);
  if (!params.success || !body.success) {
    res.status(400).json({ error: body.success ? "Invalid id" : body.error.message });
    return;
  }

  // Atomically claim the thread by transitioning pending → sending.
  // Using an intermediate "sending" state prevents dismiss from racing the
  // in-flight provider call: dismiss only accepts "pending" rows, so it will
  // return 409 while the send is in flight.
  const [claimed] = await db
    .update(emailThreadsTable)
    .set({ status: "sending" })
    .where(
      and(
        eq(emailThreadsTable.id, params.data.id),
        eq(emailThreadsTable.status, "pending")
      )
    )
    .returning();

  if (!claimed) {
    const [row] = await db
      .select()
      .from(emailThreadsTable)
      .where(eq(emailThreadsTable.id, params.data.id));
    if (!row) {
      res.status(404).json({ error: "Not found" });
    } else {
      res.status(409).json({ error: `Thread is already ${row.status}` });
    }
    return;
  }

  const replyBody = claimed.editedReply ?? claimed.aiReply ?? "";
  if (!validateSingleEmail(claimed.fromEmail) || !replyBody.trim()) {
    await db.update(emailThreadsTable).set({ status: "pending" }).where(eq(emailThreadsTable.id, claimed.id));
    res.status(400).json({ error: "The reply needs one valid customer email address and a non-empty message." });
    return;
  }
  const company = await getOrCreateCompany();
  try {
    const attempt = await createAndSendDeliveryAttempt({
      deliveryType: "email_reply",
      emailThreadId: claimed.id,
      idempotencyKey: body.data.idempotencyKey,
      recipient: claimed.fromEmail,
      subject: claimed.subject.startsWith("Re:") ? claimed.subject : `Re: ${claimed.subject}`,
      message: replyBody,
      companyName: company.name,
    });
    await db.update(emailThreadsTable)
      .set({ status: attempt.status === "accepted" ? "sent" : "pending" })
      .where(eq(emailThreadsTable.id, claimed.id));
    res.json(ApproveEmailThreadResponse.parse({
      ...attempt,
      createdAt: attempt.createdAt.toISOString(),
      updatedAt: attempt.updatedAt.toISOString(),
      acceptedAt: attempt.acceptedAt?.toISOString() ?? null,
      deliveredAt: attempt.deliveredAt?.toISOString() ?? null,
    }));
  } catch (error) {
    await db.update(emailThreadsTable).set({ status: "pending" }).where(eq(emailThreadsTable.id, claimed.id));
    if (error instanceof DeliveryConflictError) {
      res.status(409).json({ error: error.message });
      return;
    }
    throw error;
  }
});

router.post("/email-threads/:id/dismiss", async (req, res): Promise<void> => {
  const params = DismissEmailThreadParams.safeParse({ id: Number(req.params.id) });
  if (!params.success) {
    res.status(400).json({ error: "Invalid id" });
    return;
  }
  // Only allow dismissing a pending thread. "sending" is in-flight (race guard),
  // "sent" and "dismissed" are terminal states.
  const [updated] = await db
    .update(emailThreadsTable)
    .set({ status: "dismissed" })
    .where(
      and(
        eq(emailThreadsTable.id, params.data.id),
        eq(emailThreadsTable.status, "pending")
      )
    )
    .returning();
  if (!updated) {
    const [row] = await db
      .select()
      .from(emailThreadsTable)
      .where(eq(emailThreadsTable.id, params.data.id));
    if (!row) {
      res.status(404).json({ error: "Not found" });
    } else {
      res.status(409).json({ error: `Thread is already ${row.status}` });
    }
    return;
  }
  res.json(DismissEmailThreadResponse.parse(mapThread(updated)));
});

export default router;
