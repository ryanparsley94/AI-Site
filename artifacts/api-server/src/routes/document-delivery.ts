import { and, eq } from "drizzle-orm";
import { Router } from "express";
import {
  companiesTable,
  contactsTable,
  documentDeliveryAttemptsTable,
  emailThreadsTable,
  invoicesTable,
  jobsTable,
  quotesTable,
} from "@workspace/db";
import {
  ListDocumentDeliveryAttemptsQueryParams,
  ListDocumentDeliveryAttemptsResponse,
  SendInvoiceBody,
  SendInvoiceParams,
  SendInvoiceResponse,
  SendQuoteBody,
  SendQuoteParams,
  SendQuoteResponse,
} from "@workspace/api-zod";
import { requireSingleCompanyPilot } from "../lib/single-company-pilot";
import { createAndSendDeliveryAttempt, DeliveryConflictError, getAttemptByIdempotencyKey, listDocumentDeliveryAttempts } from "../lib/document-delivery";
import { QuoteError } from "../lib/quote-workflow";
import { assertShareable, publicQuote, quoteExpired, tokenHash } from "../lib/quote-acceptance";
import { db } from "@workspace/db";

const router = Router();
router.use(requireSingleCompanyPilot);

function mapAttempt(row: typeof documentDeliveryAttemptsTable.$inferSelect) {
  return {
    ...row,
    createdAt: row.createdAt.toISOString(),
    updatedAt: row.updatedAt.toISOString(),
    acceptedAt: row.acceptedAt?.toISOString() ?? null,
    deliveredAt: row.deliveredAt?.toISOString() ?? null,
  };
}

function parseAcceptanceUrl(rawUrl: string, host: string) {
  let parsed: URL;
  try {
    parsed = new URL(rawUrl);
  } catch {
    return null;
  }
  const expectedHost = (host.split(",")[0] ?? "").trim().toLowerCase();
  if (parsed.protocol !== "https:" || parsed.host.toLowerCase() !== expectedHost) return null;
  const match = parsed.pathname.match(/\/quote\/accept\/([a-f0-9]{64})$/);
  return match ? { token: match[1], url: parsed.toString() } : null;
}

async function resolveContact(contactId: number | null | undefined, companyId: number) {
  if (!contactId) return null;
  const [contact] = await db.select().from(contactsTable).where(and(
    eq(contactsTable.id, contactId),
    eq(contactsTable.companyId, companyId),
  ));
  return contact ?? null;
}

router.post("/quotes/:id/send", async (req, res): Promise<void> => {
  const params = SendQuoteParams.safeParse({ id: Number(req.params.id) });
  const body = SendQuoteBody.safeParse(req.body);
  if (!params.success || !body.success) {
    res.status(400).json({ error: body.success ? "Invalid quote id." : body.error.message });
    return;
  }

  const companyId = res.locals.pilotCompanyId as number;
  const [quote] = await db.select().from(quotesTable).where(eq(quotesTable.id, params.data.id));
  if (!quote) { res.status(404).json({ error: "Quote not found." }); return; }

  try {
    assertShareable(quote);
    publicQuote(quote);
  } catch (error) {
    if (error instanceof QuoteError) {
      res.status(error.status).json({ error: error.message });
      return;
    }
    throw error;
  }
  if (quoteExpired(quote.workflow as Parameters<typeof quoteExpired>[0])) {
    res.status(409).json({ error: "This quote has expired. Update and review it before sending." });
    return;
  }
  const acceptance = parseAcceptanceUrl(body.data.acceptanceUrl, req.get("x-forwarded-host") || req.get("host") || "");
  if (!acceptance || tokenHash(acceptance.token) !== quote.acceptanceTokenHash ||
      quote.revision !== body.data.revision || !quote.sharedAt) {
    res.status(409).json({ error: "The quote or secure response link changed. Reopen the send review and try again." });
    return;
  }

  const [job] = quote.jobId
    ? await db.select().from(jobsTable).where(and(eq(jobsTable.id, quote.jobId), eq(jobsTable.companyId, companyId)))
    : [];
  if (quote.jobId && !job) { res.status(409).json({ error: "The linked job is not available in this business." }); return; }
  if (quote.contactId && job?.contactId && quote.contactId !== job.contactId) {
    res.status(409).json({ error: "The quote contact does not match its job contact. Correct the association before sending." });
    return;
  }
  const contact = await resolveContact(quote.contactId ?? job?.contactId, companyId);
  if (!contact?.email || contact.email.trim().toLowerCase() !== body.data.recipient.trim().toLowerCase()) {
    res.status(400).json({ error: "The recipient must match the email on the quote's linked customer. Add or correct that contact email first." });
    return;
  }
  if (body.data.attachmentName !== `quote-Q-${quote.id}.pdf`) {
    res.status(400).json({ error: "The attachment name does not match this quote." });
    return;
  }
  const [company] = await db.select().from(companiesTable).where(eq(companiesTable.id, companyId));
  if (!company) { res.status(409).json({ error: "Business profile is unavailable." }); return; }
  const message = body.data.message.includes(acceptance.url)
    ? body.data.message
    : `${body.data.message.trim()}\n\nReview, accept, decline or request changes: ${acceptance.url}`;

  try {
    const attempt = await createAndSendDeliveryAttempt({
      deliveryType: "quote",
      quoteId: quote.id,
      quoteRevision: quote.revision,
      idempotencyKey: body.data.idempotencyKey,
      recipient: contact.email,
      subject: body.data.subject,
      message,
      attachmentName: body.data.attachmentName,
      attachmentBase64: body.data.attachmentBase64,
      companyName: company.name,
    });
    res.json(SendQuoteResponse.parse(mapAttempt(attempt)));
  } catch (error) {
    if (error instanceof DeliveryConflictError) {
      res.status(409).json({ error: error.message });
      return;
    }
    throw error;
  }
});

router.post("/invoices/:id/send", async (req, res): Promise<void> => {
  const params = SendInvoiceParams.safeParse({ id: Number(req.params.id) });
  const body = SendInvoiceBody.safeParse(req.body);
  if (!params.success || !body.success) {
    res.status(400).json({ error: body.success ? "Invalid invoice id." : body.error.message });
    return;
  }
  const companyId = res.locals.pilotCompanyId as number;
  const [invoice] = await db.select().from(invoicesTable).where(eq(invoicesTable.id, params.data.id));
  if (!invoice) { res.status(404).json({ error: "Invoice not found." }); return; }
  const sameKey = await getAttemptByIdempotencyKey(body.data.idempotencyKey);
  if (sameKey) {
    const matches = sameKey.deliveryType === "invoice" &&
      sameKey.invoiceId === invoice.id &&
      sameKey.recipient.toLowerCase() === body.data.recipient.trim().toLowerCase() &&
      sameKey.subject === body.data.subject.trim() &&
      sameKey.message === body.data.message &&
      sameKey.attachmentName === body.data.attachmentName;
    if (!matches) { res.status(409).json({ error: "This confirmation token was already used for a different email." }); return; }
    res.json(SendInvoiceResponse.parse(mapAttempt(sameKey)));
    return;
  }
  if (invoice.status !== "draft") {
    res.status(409).json({ error: "Only a draft invoice can be sent. Review its existing delivery status first." });
    return;
  }

  const [quote] = invoice.quoteId
    ? await db.select().from(quotesTable).where(eq(quotesTable.id, invoice.quoteId))
    : [];
  const jobId = invoice.jobId ?? quote?.jobId ?? null;
  if (invoice.jobId && quote?.jobId && invoice.jobId !== quote.jobId) {
    res.status(409).json({ error: "The invoice job does not match its accepted quote." });
    return;
  }
  const [job] = jobId
    ? await db.select().from(jobsTable).where(and(eq(jobsTable.id, jobId), eq(jobsTable.companyId, companyId)))
    : [];
  if (jobId && !job) { res.status(409).json({ error: "The linked job is not available in this business." }); return; }
  if (quote?.contactId && job?.contactId && quote.contactId !== job.contactId) {
    res.status(409).json({ error: "The invoice quote contact does not match its job contact." });
    return;
  }
  if (invoice.contactId && quote?.contactId && invoice.contactId !== quote.contactId ||
      invoice.contactId && job?.contactId && invoice.contactId !== job.contactId) {
    res.status(409).json({ error: "The invoice customer does not match its linked quote or job." });
    return;
  }
  const contact = await resolveContact(invoice.contactId ?? quote?.contactId ?? job?.contactId, companyId);
  if (!contact?.email || contact.email.trim().toLowerCase() !== body.data.recipient.trim().toLowerCase()) {
    res.status(400).json({ error: "The recipient must match the email on the invoice's linked customer. Add or correct that contact email first." });
    return;
  }
  const expectedFilename = `invoice-${invoice.invoiceNumber.replace(/\s+/g, "-").toLowerCase()}.pdf`;
  if (body.data.attachmentName !== expectedFilename) {
    res.status(400).json({ error: "The attachment name does not match this invoice." });
    return;
  }
  const [company] = await db.select().from(companiesTable).where(eq(companiesTable.id, companyId));
  if (!company) { res.status(409).json({ error: "Business profile is unavailable." }); return; }

  try {
    const attempt = await createAndSendDeliveryAttempt({
      deliveryType: "invoice",
      invoiceId: invoice.id,
      idempotencyKey: body.data.idempotencyKey,
      recipient: contact.email,
      subject: body.data.subject,
      message: body.data.message,
      attachmentName: body.data.attachmentName,
      attachmentBase64: body.data.attachmentBase64,
      companyName: company.name,
    });
    if (attempt.status === "accepted") {
      await db.update(invoicesTable).set({ status: "sent" })
        .where(and(eq(invoicesTable.id, invoice.id), eq(invoicesTable.status, "draft")));
    }
    res.json(SendInvoiceResponse.parse(mapAttempt(attempt)));
  } catch (error) {
    if (error instanceof DeliveryConflictError) {
      res.status(409).json({ error: error.message });
      return;
    }
    throw error;
  }
});

router.get("/document-delivery-attempts", async (req, res): Promise<void> => {
  const params = ListDocumentDeliveryAttemptsQueryParams.safeParse(req.query);
  if (!params.success) { res.status(400).json({ error: params.error.message }); return; }
  const companyId = res.locals.pilotCompanyId as number;
  const { deliveryType, recordId } = params.data;
  let exists = false;
  if (deliveryType === "quote") {
    const [quote] = await db.select().from(quotesTable).where(eq(quotesTable.id, recordId));
    if (quote) {
      const [job] = quote.jobId ? await db.select().from(jobsTable).where(and(
        eq(jobsTable.id, quote.jobId), eq(jobsTable.companyId, companyId),
      )) : [];
      const contact = await resolveContact(quote.contactId ?? job?.contactId, companyId);
      exists = Boolean((!quote.jobId || job) && contact);
    }
  } else if (deliveryType === "invoice") {
    const [invoice] = await db.select().from(invoicesTable).where(eq(invoicesTable.id, recordId));
    if (invoice) {
      const [quote] = invoice.quoteId ? await db.select().from(quotesTable).where(eq(quotesTable.id, invoice.quoteId)) : [];
      const jobId = invoice.jobId ?? quote?.jobId ?? null;
      const [job] = jobId ? await db.select().from(jobsTable).where(and(
        eq(jobsTable.id, jobId), eq(jobsTable.companyId, companyId),
      )) : [];
      if (invoice.contactId && quote?.contactId && invoice.contactId !== quote.contactId ||
          invoice.contactId && job?.contactId && invoice.contactId !== job.contactId) {
        res.status(404).json({ error: "Record not found." }); return;
      }
      const contactId = invoice.contactId ?? quote?.contactId ?? job?.contactId;
      const contact = await resolveContact(contactId, companyId);
      exists = Boolean((!jobId || job) && contact);
    }
  } else {
    const [thread] = await db.select().from(emailThreadsTable).where(eq(emailThreadsTable.id, recordId));
    if (thread) {
      exists = thread.contactId ? Boolean(await resolveContact(thread.contactId, companyId)) : true;
    }
  }
  if (!exists) { res.status(404).json({ error: "Record not found." }); return; }
  const attempts = await listDocumentDeliveryAttempts({ deliveryType, recordId });
  res.json(ListDocumentDeliveryAttemptsResponse.parse(attempts.map(mapAttempt)));
});

export default router;
