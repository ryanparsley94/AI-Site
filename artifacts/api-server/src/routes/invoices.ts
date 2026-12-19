import { Router } from "express";
import { randomUUID } from "node:crypto";
import { and, eq, desc } from "drizzle-orm";
import { db, invoicesTable, quotesTable, jobsTable, contactsTable } from "@workspace/db";
import { acceptedQuoteToInvoice, QuoteError } from "../lib/quote-workflow";
import { requireSingleCompanyPilot } from "../lib/single-company-pilot";
import {
  validateInvoiceLines,
  ListInvoicesResponse,
  CreateInvoiceBody,
  CreateInvoiceResponse,
  GetInvoiceParams,
  GetInvoiceResponse,
  UpdateInvoiceParams,
  UpdateInvoiceBody,
  UpdateInvoiceResponse,
  DeleteInvoiceParams,
} from "@workspace/api-zod";

const router = Router();
router.use(requireSingleCompanyPilot);
function mapInvoice(inv: typeof invoicesTable.$inferSelect) {
  return {
    ...inv,
    subtotal: Number(inv.subtotal),
    vatPercent: Number(inv.vatPercent),
    vatAmount: Number(inv.vatAmount),
    total: Number(inv.total),
    lineItems: Array.isArray(inv.lineItems) ? inv.lineItems : [],
    createdAt: inv.createdAt.toISOString(),
  };
}

router.get("/invoices", async (req, res): Promise<void> => {
  let query = db.select().from(invoicesTable).orderBy(desc(invoicesTable.createdAt)).$dynamic();
  if (req.query.jobId) {
    query = query.where(eq(invoicesTable.jobId, Number(req.query.jobId)));
  }
  const rows = await query;
  res.json(ListInvoicesResponse.parse(rows.map(mapInvoice)));
});

router.post("/invoices", async (req, res): Promise<void> => {
  const parsed = CreateInvoiceBody.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: parsed.error.message });
    return;
  }
  const { subtotal: _subtotal, vatPercent, vatAmount: _vatAmount, total: _total, lineItems, ...rest } = parsed.data;
  const companyId = res.locals.pilotCompanyId as number;
  let contactId = rest.contactId ?? null;
  const [linkedJob] = rest.jobId ? await db.select().from(jobsTable).where(and(
    eq(jobsTable.id, rest.jobId), eq(jobsTable.companyId, companyId),
  )) : [];
  if (rest.jobId && !linkedJob) { res.status(404).json({ error: "The linked job was not found in this business." }); return; }
  if (linkedJob?.contactId) {
    if (contactId && contactId !== linkedJob.contactId) {
      res.status(409).json({ error: "The invoice customer does not match the linked job customer." });
      return;
    }
    contactId = linkedJob.contactId;
  }
  if (rest.quoteId) {
    const [quote] = await db.select().from(quotesTable).where(eq(quotesTable.id, rest.quoteId));
    if (!quote) { res.status(404).json({ error: "The linked quote was not found." }); return; }
    if (rest.jobId && quote.jobId !== rest.jobId) { res.status(409).json({ error: "The selected job does not match the quote." }); return; }
    if (quote.jobId) {
      const [quoteJob] = await db.select().from(jobsTable).where(and(
        eq(jobsTable.id, quote.jobId), eq(jobsTable.companyId, companyId),
      ));
      if (!quoteJob) { res.status(409).json({ error: "The quote job is not available in this business." }); return; }
    }
    if (quote.contactId) {
      const [quoteContact] = await db.select().from(contactsTable).where(and(
        eq(contactsTable.id, quote.contactId), eq(contactsTable.companyId, companyId),
      ));
      if (!quoteContact) { res.status(409).json({ error: "The quote customer is not available in this business." }); return; }
      if (contactId && contactId !== quote.contactId) {
        res.status(409).json({ error: "The invoice customer does not match the accepted quote customer." });
        return;
      }
      contactId = quote.contactId;
    }
    if (quote?.workflow) {
      try {
        const invoice = await acceptedQuoteToInvoice(quote.id);
        res.status(201).json(CreateInvoiceResponse.parse(mapInvoice(invoice)));
      } catch (error) {
        if (error instanceof QuoteError) res.status(error.status).json({ error: error.message });
        else throw error;
      }
      return;
    }
  }
  if (contactId) {
    const [contact] = await db.select({ id: contactsTable.id }).from(contactsTable).where(and(
      eq(contactsTable.id, contactId), eq(contactsTable.companyId, companyId),
    ));
    if (!contact) { res.status(404).json({ error: "The linked customer was not found in this business." }); return; }
  }

  // The database, not the client, owns invoice arithmetic. Never persist
  // a temporary number or leave a partial invoice if the second write fails.
  let totals: ReturnType<typeof validateInvoiceLines>;
  try {
    totals = validateInvoiceLines(lineItems, vatPercent);
  } catch (error) {
    res.status(422).json({ error: (error as Error).message });
    return;
  }
  const row = await db.transaction(async tx => {
    const [draft] = await tx.insert(invoicesTable).values({
      ...rest,
      contactId,
      invoiceNumber: `PENDING-${randomUUID()}`,
      lineItems: totals.lineItems,
      subtotal: totals.subtotal.toFixed(2),
      vatPercent: totals.vatPercent.toFixed(2),
      vatAmount: totals.vatAmount.toFixed(2),
      total: totals.total.toFixed(2),
    }).returning();
    const [numbered] = await tx.update(invoicesTable)
      .set({ invoiceNumber: `INV-${String(draft.id).padStart(4, "0")}` })
      .where(eq(invoicesTable.id, draft.id)).returning();
    return numbered;
  });

  res.status(201).json(CreateInvoiceResponse.parse(mapInvoice(row)));
});

router.get("/invoices/:id", async (req, res): Promise<void> => {
  const params = GetInvoiceParams.safeParse({ id: Number(req.params.id) });
  if (!params.success) { res.status(400).json({ error: "Invalid id" }); return; }
  const [row] = await db.select().from(invoicesTable).where(eq(invoicesTable.id, params.data.id));
  if (!row) { res.status(404).json({ error: "Not found" }); return; }
  res.json(GetInvoiceResponse.parse(mapInvoice(row)));
});

router.patch("/invoices/:id", async (req, res): Promise<void> => {
  const params = UpdateInvoiceParams.safeParse({ id: Number(req.params.id) });
  if (!params.success) { res.status(400).json({ error: "Invalid id" }); return; }
  const parsed = UpdateInvoiceBody.safeParse(req.body);
  if (!parsed.success) { res.status(400).json({ error: parsed.error.message }); return; }
  const [existingInvoice] = await db.select().from(invoicesTable).where(eq(invoicesTable.id, params.data.id));
  if (!existingInvoice) { res.status(404).json({ error: "Invoice not found." }); return; }
  if (existingInvoice.quoteId) {
    const [quote] = await db.select().from(quotesTable).where(eq(quotesTable.id, existingInvoice.quoteId));
    if (quote?.workflow && quote.status === "accepted" &&
        ["lineItems", "subtotal", "vatPercent", "vatAmount", "total", "quoteId"].some(key => key in parsed.data)) {
      res.status(409).json({ error: "This invoice retains its accepted quote prices. Create a revised quote for variations." });
      return;
    }
  }
  const { subtotal, vatPercent, vatAmount, total, lineItems, ...rest } = parsed.data;
  const updateData: Record<string, unknown> = { ...rest };
  if ([lineItems, subtotal, vatPercent, vatAmount, total].some(value => value !== undefined)) {
    if (existingInvoice.status !== "draft") { res.status(409).json({ error: "Only draft invoice prices can be edited." }); return; }
    try {
      const totals = validateInvoiceLines(
        lineItems ?? mapInvoice(existingInvoice).lineItems,
        vatPercent ?? Number(existingInvoice.vatPercent),
      );
      Object.assign(updateData, {
        lineItems: totals.lineItems,
        subtotal: totals.subtotal.toFixed(2),
        vatPercent: totals.vatPercent.toFixed(2),
        vatAmount: totals.vatAmount.toFixed(2),
        total: totals.total.toFixed(2),
      });
    } catch (error) {
      res.status(422).json({ error: (error as Error).message });
      return;
    }
  }
  const [row] = await db
    .update(invoicesTable)
    .set(updateData)
    .where(eq(invoicesTable.id, params.data.id))
    .returning();
  if (!row) { res.status(404).json({ error: "Not found" }); return; }
  res.json(UpdateInvoiceResponse.parse(mapInvoice(row)));
});

router.delete("/invoices/:id", async (req, res): Promise<void> => {
  const params = DeleteInvoiceParams.safeParse({ id: Number(req.params.id) });
  if (!params.success) { res.status(400).json({ error: "Invalid id" }); return; }
  await db.delete(invoicesTable).where(eq(invoicesTable.id, params.data.id));
  res.status(204).end();
});

export default router;
