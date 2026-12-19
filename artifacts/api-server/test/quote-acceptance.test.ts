import assert from "node:assert/strict";
import { test, before, after } from "node:test";
import express from "express";
import { eq, inArray } from "drizzle-orm";
import { db, quotesTable, quoteVersionsTable, invoicesTable, jobsTable, companiesTable, contactsTable, contactSitesTable, documentDeliveryAttemptsTable, emailThreadsTable, pool } from "@workspace/db";
import { blankQuoteWorkflow, calculateQuote } from "@workspace/api-zod";
import { financialFields } from "../src/lib/quote-workflow";
import {
  createAndSendDeliveryAttempt,
  DeliveryConflictError,
  getResendReadiness,
  listDocumentDeliveryAttempts,
  markDeliveryAttemptFromWebhook,
  setDocumentEmailProviderForTests,
} from "../src/lib/document-delivery";
import { quoteSharingRouter, publicQuoteRouter } from "../src/routes/quote-acceptance";
import quotesRouter from "../src/routes/quotes";
import invoicesRouter from "../src/routes/invoices";
import documentDeliveryRouter from "../src/routes/document-delivery";
import emailThreadsRouter from "../src/routes/email-threads";
import importsRouter from "../src/routes/imports";
import { adminOnly } from "../src/lib/adminAuth";
import { assertVerifiedDisposableFixtureDatabase } from "./assert-disposable-fixture-db";

const ids: number[] = [];
const jobIds: number[] = [];
const invoiceIds: number[] = [];
const emailThreadIds: number[] = [];
const importedContactIds: number[] = [];
const importedSiteIds: number[] = [];
let fictionalCompanyId: number | null = null;
let fictionalContactId: number | null = null;

before(async () => {
  await assertVerifiedDisposableFixtureDatabase();
  // These integration tests must never send to an external inbox.
  delete process.env.RESEND_API_KEY;
  delete process.env.RESEND_FROM_EMAIL;
  const { rows } = await pool.query<{
    companies: number;
    contacts: number;
    quotes: number;
    jobs: number;
    invoices: number;
    document_attempts: number;
    email_threads: number;
    contact_sites: number;
  }>(`
    SELECT (SELECT count(*)::int FROM companies) AS companies,
           (SELECT count(*)::int FROM contacts) AS contacts,
           (SELECT count(*)::int FROM quotes) AS quotes,
           (SELECT count(*)::int FROM jobs) AS jobs,
           (SELECT count(*)::int FROM invoices) AS invoices,
            (SELECT count(*)::int FROM document_delivery_attempts) AS document_attempts,
            (SELECT count(*)::int FROM email_threads) AS email_threads,
            (SELECT count(*)::int FROM contact_sites) AS contact_sites
  `);
  if (rows.length !== 1 || Object.values(rows[0]).some((count) => count !== 0)) {
    throw new Error("The verified disposable database must start without company or workflow fixtures.");
  }
  const [company] = await db.insert(companiesTable).values({
    name: "CREWON Fictional Fixture Company",
    phone: "07000000000",
    email: "fictional-crew@test.invalid",
    timezone: "Europe/London",
  }).returning({ id: companiesTable.id });
  fictionalCompanyId = company.id;
  const [contact] = await db.insert(contactsTable).values({
    companyId: company.id,
    name: "Test customer",
    phone: "07000000000",
    email: "fictional.customer@example.invalid",
    address: "Test site",
    type: "customer",
  }).returning({ id: contactsTable.id });
  fictionalContactId = contact.id;
});

const fixture = express();
fixture.use(express.json());
fixture.use("/api", publicQuoteRouter);
// Test harness only: never changes the production app's authentication.
fixture.use("/api", quoteSharingRouter, quotesRouter, documentDeliveryRouter, invoicesRouter, emailThreadsRouter, importsRouter);
const server = fixture.listen(0);
const protectedApp = express();
protectedApp.use("/api", adminOnly, quoteSharingRouter);
const actual = protectedApp.listen(0);
const origin = () => `http://127.0.0.1:${(server.address() as { port: number }).port}/api`;
after(async () => {
  try {
    if (fictionalCompanyId !== null) {
      const quoteRows = ids.length
        ? await db.select({ jobId: quotesTable.jobId }).from(quotesTable).where(inArray(quotesTable.id, ids))
        : [];
      const linkedJobIds = quoteRows.flatMap(row => row.jobId === null ? [] : [row.jobId]);
      if (invoiceIds.length) await db.delete(invoicesTable).where(inArray(invoicesTable.id, invoiceIds));
      if (ids.length) {
        await db.delete(invoicesTable).where(inArray(invoicesTable.quoteId, ids));
        await db.delete(quoteVersionsTable).where(inArray(quoteVersionsTable.quoteId, ids));
        await db.delete(quotesTable).where(inArray(quotesTable.id, ids));
      }
      const allJobIds = [...new Set([...jobIds, ...linkedJobIds])];
      if (allJobIds.length) await db.delete(jobsTable).where(inArray(jobsTable.id, allJobIds));
      if (importedSiteIds.length) await db.delete(contactSitesTable).where(inArray(contactSitesTable.id, importedSiteIds));
      if (importedContactIds.length) await db.delete(contactsTable).where(inArray(contactsTable.id, importedContactIds));
      if (emailThreadIds.length) await db.delete(emailThreadsTable).where(inArray(emailThreadsTable.id, emailThreadIds));
      if (fictionalContactId !== null) await db.delete(contactsTable).where(eq(contactsTable.id, fictionalContactId));
      await db.delete(documentDeliveryAttemptsTable);
      await db.delete(companiesTable).where(eq(companiesTable.id, fictionalCompanyId));
    }
  } finally {
    server.close();
    actual.close();
    await pool.end();
  }
});
async function create() {
  assert.ok(fictionalCompanyId !== null, "The verified fictional company fixture must exist.");
  const w = blankQuoteWorkflow();
  Object.assign(w, { customerName: "Test customer", customerPhone: "07000000000", customerEmail: "fictional.customer@example.invalid", siteAddress: "Test site", scope: "Install test fitting",
    paymentTerms: "Balance on completion", validUntil: "2099-12-31" });
  w.sections[0].items = [{ id: "fixture-line", type: "materials", description: "Test fitting", quantity: 2,
    unit: "item", costPrice: 3.25, sellPrice: 10, source: "PRIVATE SUPPLIER", sourceUrl: "https://private.invalid" }];
  w.deposit = { mode: "percentage", value: 25 };
  const [q] = await db.insert(quotesTable).values({
    title: "Acceptance integration fixture", status: "reviewed", contactId: fictionalContactId, workflow: w, ...financialFields(w),
    companySnapshot: { id: fictionalCompanyId, name: "CREWON Fictional Fixture Company", phone: "07000000000", timezone: "Europe/London",
      createdAt: new Date().toISOString(), email: "test@example.invalid", privateKey: "NEVER EXPOSE" },
  }).returning();
  ids.push(q.id);
  return q;
}
async function request(path: string, method = "GET", body?: unknown, extraHeaders: Record<string, string> = {}) {
  const r = await fetch(`${origin()}${path}`, { method, headers: { "Content-Type": "application/json", ...extraHeaders },
    signal: AbortSignal.timeout(10000),
    ...(body !== undefined ? { body: JSON.stringify(body) } : {}) });
  return { status: r.status, body: await r.json(), headers: r.headers };
}
async function csvRequest(path: string, csv: string) {
  const r = await fetch(`${origin()}${path}`, {
    method: "POST",
    headers: { "Content-Type": "text/csv" },
    signal: AbortSignal.timeout(10000),
    body: csv,
  });
  return { status: r.status, body: await r.json() };
}
async function share(id: number) {
  const r = await request(`/quotes/${id}/acceptance-link`, "POST");
  assert.equal(r.status, 200);
  return r.body.path.split("/").pop() as string;
}

test("Public quote responses preserve privacy, status, locking and revision safety", async () => {
  const protectedResponse = await fetch(`http://127.0.0.1:${(actual.address() as { port: number }).port}/api/quotes/1/acceptance-link`, { method: "POST" });
  assert.equal(protectedResponse.status, 401);
  assert.equal((await request("/public/quotes/invalid")).status, 404);
  const q = await create();
  const token = await share(q.id);
  const page = await request(`/public/quotes/${token}`);
  assert.equal(page.status, 200);
  assert.equal(page.headers.get("cache-control"), "no-store");
  const serialized = JSON.stringify(page.body);
  for (const sensitive of ["costPrice", "costTotal", "profit", "margin", "sourceUrl", "PRIVATE SUPPLIER", "NEVER EXPOSE", "acceptanceTokenHash"]) {
    assert.ok(!serialized.includes(sensitive), sensitive);
  }
  assert.equal(page.body.total, 24);
  assert.equal(page.body.subtotal, 20);
  assert.equal(page.body.vatPercent, 20);
  assert.equal(page.body.vatAmount, 4);
  assert.equal(page.body.depositAmount, 6);
  assert.equal(page.body.balance, 18);
  assert.equal((await request(`/public/quotes/${token}`, "POST", { action: "accept", revision: 1 })).status, 409);
  const attempts = await Promise.all(["accept", "request_changes"].map(action =>
    request(`/public/quotes/${token}`, "POST", { action, revision: page.body.revision, message: "Please change this" })));
  assert.deepEqual(attempts.map(r => r.status).sort(), [200, 409]);
  const [saved] = await db.select().from(quotesTable).where(eq(quotesTable.id, q.id));
  assert.ok(["accepted", "changes_requested"].includes(saved.status));
  assert.ok(saved.respondedAt);
  if (saved.status === "accepted") {
    assert.ok(saved.acceptedAt);
    assert.equal((await request(`/quotes/${q.id}`, "PATCH", { title: "Cannot change", revision: saved.revision })).status, 409);
  }
  const second = await create();
  const oldToken = await share(second.id);
  const newToken = await share(second.id);
  assert.notEqual(oldToken, newToken);
  assert.equal((await request(`/public/quotes/${oldToken}`)).status, 404);
  const pending = (await request(`/public/quotes/${newToken}`)).body;
  assert.equal((await request(`/public/quotes/${newToken}`, "POST", { action: "request_changes", revision: pending.revision, message: "   " })).status, 400);
  const changes = await request(`/public/quotes/${newToken}`, "POST", { action: "request_changes", revision: pending.revision, message: " Move the fitting " });
  assert.equal(changes.status, 200);
  assert.equal(changes.body.status, "changes_requested");
  assert.equal(changes.body.changeRequest, "Move the fitting");
  assert.equal((await request(`/quotes/${second.id}/acceptance-link`, "POST")).status, 409);
  const edited = await request(`/quotes/${second.id}`, "PATCH", { status: "reviewed", revision: changes.body.revision });
  assert.equal(edited.status, 200);
  assert.equal((await request(`/public/quotes/${newToken}`)).status, 404);
  const fresh = await share(second.id);
  const freshPage = (await request(`/public/quotes/${fresh}`)).body;
  const acceptance = await request(`/public/quotes/${fresh}`, "POST", { action: "accept", revision: freshPage.revision });
  assert.equal(acceptance.status, 200);
  assert.equal(acceptance.body.status, "accepted");
  const [accepted] = await db.select().from(quotesTable).where(eq(quotesTable.id, second.id));
  assert.ok(accepted.acceptedAt);
  const duplicate = await request(`/quotes/${second.id}/duplicate`, "POST");
  assert.equal(duplicate.status, 201);
  ids.push(duplicate.body.id);
  const [copy] = await db.select().from(quotesTable).where(eq(quotesTable.id, duplicate.body.id));
  assert.equal(copy.acceptanceTokenHash, null);
  assert.equal(copy.status, "draft");
  assert.equal((await request(`/quotes/${copy.id}/acceptance-link`, "POST")).status, 409);
  const third = await create();
  const expiredToken = await share(third.id);
  await db.update(quotesTable).set({ workflow: { ...third.workflow as object, validUntil: "2000-01-01" } }).where(eq(quotesTable.id, third.id));
  const expired = (await request(`/public/quotes/${expiredToken}`)).body;
  assert.equal(expired.expired, true);
  assert.equal((await request(`/public/quotes/${expiredToken}`, "POST", { action: "accept", revision: expired.revision })).status, 409);
  const fourth = await create();
  const editedToken = await share(fourth.id);
  const editPage = (await request(`/public/quotes/${editedToken}`)).body;
  assert.equal((await request(`/quotes/${fourth.id}`, "PATCH", { title: "Revised scope", revision: editPage.revision })).status, 200);
  assert.equal((await request(`/public/quotes/${editedToken}`)).status, 404);
});

test("Customer-approved quote becomes one job and one invoice with original totals", async () => {
  const quote = await create();
  // Exercise the contractor review transition, not only a pre-reviewed fixture.
  const draft = await request(`/quotes/${quote.id}`, "PATCH", {
    status: "draft", revision: quote.revision,
  });
  assert.equal(draft.status, 200);
  assert.equal(draft.body.status, "draft");
  assert.equal((await request(`/quotes/${quote.id}/acceptance-link`, "POST")).status, 409);
  const reviewed = await request(`/quotes/${quote.id}`, "PATCH", {
    status: "reviewed", revision: draft.body.revision,
  });
  assert.equal(reviewed.status, 200);
  assert.equal(reviewed.body.status, "reviewed");
  const token = await share(quote.id);
  const publicPage = await request(`/public/quotes/${token}`);
  assert.equal(publicPage.status, 200);
  assert.equal(publicPage.body.total, 24);
  assert.equal(publicPage.body.subtotal, 20);
  assert.equal(publicPage.body.vatPercent, 20);
  assert.equal(publicPage.body.vatAmount, 4);
  assert.equal(publicPage.body.depositAmount, 6);
  assert.equal(publicPage.body.balance, 18);

  const response = await request(`/public/quotes/${token}`, "POST", {
    action: "accept", revision: publicPage.body.revision,
  });
  assert.equal(response.status, 200);
  assert.equal(response.body.status, "accepted");

  const scheduledAt = "2026-12-04T09:00:00.000Z";
  const job = await request(`/quotes/${quote.id}/convert-job`, "POST", { scheduledAt });
  assert.equal(job.status, 200);
  assert.equal(job.body.status, "scheduled");
  assert.equal(job.body.contactName, "Test customer");
  assert.equal(job.body.contactPhone, "07000000000");
  assert.equal(job.body.contactId, fictionalContactId);
  assert.equal(job.body.address, "Test site");
  assert.equal(job.body.scheduledAt, scheduledAt);
  assert.equal(job.body.estimatedValue, 24);
  jobIds.push(job.body.id);

  // Retried requests must return the same job; never duplicate work bookings.
  const jobRetry = await request(`/quotes/${quote.id}/convert-job`, "POST", { scheduledAt });
  assert.equal(jobRetry.status, 200);
  assert.equal(jobRetry.body.id, job.body.id);

  const invoice = await request(`/quotes/${quote.id}/convert-invoice`, "POST");
  assert.equal(invoice.status, 200);
  assert.equal(invoice.body.total, 24);
  assert.equal(invoice.body.jobId, job.body.id);
  assert.equal(invoice.body.contactId, fictionalContactId);
  invoiceIds.push(invoice.body.id);

  // Retried conversions must not issue a second invoice number.
  const invoiceRetry = await request(`/quotes/${quote.id}/convert-invoice`, "POST");
  assert.equal(invoiceRetry.status, 200);
  assert.equal(invoiceRetry.body.id, invoice.body.id);
  assert.equal(invoiceRetry.body.invoiceNumber, invoice.body.invoiceNumber);

  const storedInvoices = await db.select().from(invoicesTable).where(eq(invoicesTable.quoteId, quote.id));
  assert.equal(storedInvoices.length, 1, "Retrying invoice conversion must not create a second invoice.");
  assert.equal(Number(storedInvoices[0].subtotal), 20);
  assert.equal(Number(storedInvoices[0].vatAmount), 4);
  assert.equal(Number(storedInvoices[0].total), 24);
  const storedJobs = await db.select().from(jobsTable).where(eq(jobsTable.id, job.body.id));
  assert.equal(storedJobs.length, 1, "Retrying job conversion must not create a second job.");

  const [stored] = await db.select().from(quotesTable).where(eq(quotesTable.id, quote.id));
  assert.equal(stored.jobId, job.body.id);
  assert.equal(stored.status, "accepted");
  assert.equal(Number(stored.totalIncVat), 24);
});

test("Declines record one immutable decision, keep GET read-only, and expose failed email retry state", async () => {
  assert.ok(fictionalCompanyId !== null);
  await db.update(companiesTable).set({ email: null }).where(eq(companiesTable.id, fictionalCompanyId));
  const quote = await create();
  const token = await share(quote.id);
  const page = await request(`/public/quotes/${token}`);
  assert.equal(page.body.status, "reviewed");
  assert.equal(page.body.respondedAt, null);
  const [before] = await db.select().from(quotesTable).where(eq(quotesTable.id, quote.id));
  assert.equal(before.status, "reviewed", "A public GET must never record a decision.");

  const submitted = await request(`/public/quotes/${token}`, "POST", {
    action: "decline", revision: page.body.revision, message: "The timing does not work.",
  });
  assert.equal(submitted.status, 200);
  assert.equal(submitted.body.status, "declined");
  assert.equal(submitted.body.responseReason, "The timing does not work.");
  assert.ok(submitted.body.respondedAt);
  assert.equal(submitted.body.total, 24);
  assert.equal(submitted.body.id, quote.id);

  const retryPost = await request(`/public/quotes/${token}`, "POST", {
    action: "decline", revision: page.body.revision, message: "A changed retry reason is ignored.",
  });
  assert.equal(retryPost.status, 200);
  const [stored] = await db.select().from(quotesTable).where(eq(quotesTable.id, quote.id));
  assert.equal(stored.status, "declined");
  assert.equal((stored.responseHistory as unknown[]).length, 1);
  assert.equal(stored.responseReason, "The timing does not work.");
  assert.equal(stored.responseNotificationStatus, "failed");
  assert.match(stored.responseNotificationError ?? "", /email is not configured/i);

  const retry = await request(`/quotes/${quote.id}/response-notification/retry`, "POST");
  assert.equal(retry.status, 200);
  assert.equal(retry.body.responseNotificationStatus, "failed");
  assert.equal((retry.body.responseHistory as unknown[]).length, 1);
});

test("stale writes conflict and accepted quote conversion preserves penny totals without duplicates", async () => {
  const w = blankQuoteWorkflow();
  Object.assign(w, {
    customerName: "Disposable conversion fixture",
    customerPhone: "020 0000 0000",
    siteAddress: "1 Disposable Test Road",
    scope: "Test conversion only",
    paymentTerms: "Balance due on completion",
    validUntil: "2099-12-31",
  });
  w.sections = [{ id: "test-work", title: "Penny test lines", items: [
    { id: "materials-1", type: "materials", description: "Fixture material", quantity: 3, unit: "each", costPrice: 0.12, sellPrice: 0.335, source: "Private supplier" },
    { id: "labour-1", type: "labour", description: "Fixture labour", quantity: 1.5, unit: "hours", costPrice: 3.01, sellPrice: 12.345 },
    { id: "other-1", type: "other", description: "Fixture allowance", quantity: 2.25, unit: "item", costPrice: 0.04, sellPrice: 0.111 },
  ] }];
  w.deposit = { mode: "percentage", value: 25 };
  const totals = calculateQuote(w);
  assert.deepEqual(totals.lines.map(line => line.total), [1.02, 18.53, 0.25]);
  assert.equal(totals.subtotal, 19.8);
  assert.equal(totals.vatAmount, 3.96);
  assert.equal(totals.total, 23.76);
  assert.equal(totals.depositAmount, 5.94);
  assert.equal(totals.balance, 17.82);

  const [q] = await db.insert(quotesTable).values({
    title: "Disposable conversion fixture", status: "accepted", revision: 7,
    workflow: w, ...financialFields(w),
  }).returning();
  ids.push(q.id);

  const stale = await request(`/quotes/${q.id}`, "PATCH", {
    title: "Must not overwrite", revision: 6,
  });
  assert.equal(stale.status, 409);
  const acceptedEdit = await request(`/quotes/${q.id}`, "PATCH", {
    title: "Accepted quote must stay fixed", revision: 7,
  });
  assert.equal(acceptedEdit.status, 409);
  const [unchanged] = await db.select().from(quotesTable).where(eq(quotesTable.id, q.id));
  assert.equal(unchanged.title, "Disposable conversion fixture");
  assert.equal(unchanged.revision, 7);

  const [firstInvoice, retryInvoice] = await Promise.all([
    request(`/quotes/${q.id}/convert-invoice`, "POST", {}),
    request(`/quotes/${q.id}/convert-invoice`, "POST", {}),
  ]);
  assert.equal(firstInvoice.status, 200);
  assert.equal(retryInvoice.status, 200);
  assert.equal(firstInvoice.body.id, retryInvoice.body.id);
  assert.equal(firstInvoice.body.subtotal, 19.8);
  assert.equal(firstInvoice.body.vatAmount, 3.96);
  assert.equal(firstInvoice.body.total, 23.76);
  assert.deepEqual(firstInvoice.body.lineItems.map((line: { total: number }) => line.total), [1.02, 18.53, 0.25]);
  assert.ok(firstInvoice.body.notes.includes("Deposit requested: £5.94"));
  assert.ok(!JSON.stringify(firstInvoice.body).includes("Private supplier"));
  const linkedInvoices = await db.select({ id: invoicesTable.id })
    .from(invoicesTable).where(eq(invoicesTable.quoteId, q.id));
  assert.equal(linkedInvoices.length, 1);

  const jobBody = { scheduledAt: "2099-06-01T09:00:00.000Z" };
  const [firstJob, retryJob] = await Promise.all([
    request(`/quotes/${q.id}/convert-job`, "POST", jobBody),
    request(`/quotes/${q.id}/convert-job`, "POST", jobBody),
  ]);
  assert.equal(firstJob.status, 200);
  assert.equal(retryJob.status, 200);
  assert.equal(firstJob.body.id, retryJob.body.id);
  assert.equal(firstJob.body.estimatedValue, 23.76);
  const [savedQuote] = await db.select().from(quotesTable).where(eq(quotesTable.id, q.id));
  assert.equal(savedQuote.jobId, firstJob.body.id);
  const [linkedInvoice] = await db.select().from(invoicesTable).where(eq(invoicesTable.quoteId, q.id));
  assert.equal(linkedInvoice.jobId, firstJob.body.id);
  const linkedJobs = await db.select({ id: jobsTable.id }).from(jobsTable)
    .where(eq(jobsTable.id, firstJob.body.id));
  assert.equal(linkedJobs.length, 1);
});

test("mocked document email records PDF, idempotency, unknown-safe retry and webhook status", async () => {
  const quote = await create();
  const pdf = Buffer.from("%PDF-1.4 fictional fixture").toString("base64");
  const providerInputs: Array<{ to: string; attachmentName?: string; attachmentBase64?: string }> = [];
  setDocumentEmailProviderForTests(async (input) => {
    providerInputs.push(input);
    return { status: "accepted", providerMessageId: "mock-provider-message-1" };
  });
  const input = {
    deliveryType: "quote" as const,
    quoteId: quote.id,
    quoteRevision: quote.revision,
    idempotencyKey: "fixture-quote-send-0001",
    recipient: "fictional.customer@example.invalid",
    subject: "Fictional quote review",
    message: "Please review this fictional quote.",
    attachmentName: `quote-${quote.id}.pdf`,
    attachmentBase64: pdf,
    companyName: "CREWON Fictional Fixture Company",
  };
  try {
    const first = await createAndSendDeliveryAttempt(input);
    const retry = await createAndSendDeliveryAttempt(input);
    assert.equal(first.status, "accepted");
    assert.equal(first.recipient, input.recipient);
    assert.equal(first.attachmentName, input.attachmentName);
    assert.equal(retry.id, first.id);
    assert.equal(providerInputs.length, 1, "Same idempotency key must not call the provider twice.");
    assert.equal(providerInputs[0].to, input.recipient);
    assert.equal(providerInputs[0].attachmentName, input.attachmentName);
    assert.equal(providerInputs[0].attachmentBase64, pdf);

    await assert.rejects(
      () => createAndSendDeliveryAttempt({ ...input, idempotencyKey: "fixture-quote-send-0002" }),
      DeliveryConflictError,
      "A second send with a new key must be blocked while the prior provider result is active.",
    );
    assert.equal(await markDeliveryAttemptFromWebhook("mock-provider-message-1", "email.delivered"), true);
    const attempts = await listDocumentDeliveryAttempts({ deliveryType: "quote", recordId: quote.id });
    assert.equal(attempts.length, 1);
    assert.equal(attempts[0].status, "delivered");
    assert.ok(attempts[0].deliveredAt);
  } finally {
    setDocumentEmailProviderForTests(null);
  }
});

test("missing email configuration is saved as failed and never invokes a provider", async () => {
  const quote = await create();
  delete process.env.RESEND_API_KEY;
  delete process.env.RESEND_FROM_EMAIL;
  delete process.env.RESEND_WEBHOOK_SECRET;
  setDocumentEmailProviderForTests(null);
  const readiness = getResendReadiness();
  assert.deepEqual(readiness.missing.sort(), ["RESEND_API_KEY", "RESEND_FROM_EMAIL"]);
  assert.equal(readiness.webhookConfigured, false);

  const attempt = await createAndSendDeliveryAttempt({
    deliveryType: "quote",
    quoteId: quote.id,
    quoteRevision: quote.revision,
    idempotencyKey: "fixture-unconfigured-send-0001",
    recipient: "fictional.customer@example.invalid",
    subject: "Fictional quote review",
    message: "This is not sent.",
    attachmentName: `quote-${quote.id}.pdf`,
    attachmentBase64: Buffer.from("%PDF-1.4 fictional fixture").toString("base64"),
    companyName: "CREWON Fictional Fixture Company",
  });
  assert.equal(attempt.status, "failed");
  assert.match(attempt.error ?? "", /RESEND_API_KEY/);
  assert.match(attempt.error ?? "", /RESEND_FROM_EMAIL/);
  assert.equal(attempt.providerMessageId, null);
});

test("reviewed quote send endpoint validates the linked recipient and secure revision link", async () => {
  const quote = await create();
  const token = await share(quote.id);
  const [shared] = await db.select().from(quotesTable).where(eq(quotesTable.id, quote.id));
  const calls: string[] = [];
  setDocumentEmailProviderForTests(async (input) => {
    calls.push(input.to);
    return { status: "accepted", providerMessageId: "mock-route-quote-1" };
  });
  const body = {
    idempotencyKey: "fixture-route-quote-send-0001",
    recipient: "fictional.customer@example.invalid",
    subject: "Fictional quote",
    message: "Review your quote.",
    attachmentName: `quote-Q-${quote.id}.pdf`,
    attachmentBase64: Buffer.from("%PDF-1.4 fictional quote").toString("base64"),
    revision: shared.revision,
    acceptanceUrl: `https://fictional.invalid/quote/accept/${token}`,
  };
  try {
    const invalidRecipient = await request(`/quotes/${quote.id}/send`, "POST", {
      ...body, recipient: "someone-else@example.invalid",
    }, { "x-forwarded-host": "fictional.invalid" });
    assert.equal(invalidRecipient.status, 400);

    const first = await request(`/quotes/${quote.id}/send`, "POST", body, { "x-forwarded-host": "fictional.invalid" });
    assert.equal(first.status, 200);
    assert.equal(first.body.status, "accepted");
    assert.equal(first.body.recipient, body.recipient);
    assert.equal(first.body.quoteRevision, shared.revision);
    assert.equal(calls.length, 1);
    const retry = await request(`/quotes/${quote.id}/send`, "POST", body, { "x-forwarded-host": "fictional.invalid" });
    assert.equal(retry.status, 200);
    assert.equal(retry.body.id, first.body.id);
    assert.equal(calls.length, 1, "The same confirmation token must not send twice.");
    const reusedForDifferentContent = await request(`/quotes/${quote.id}/send`, "POST", {
      ...body, message: "Changed after confirmation.",
    }, { "x-forwarded-host": "fictional.invalid" });
    assert.equal(reusedForDifferentContent.status, 409);
    assert.equal(calls.length, 1);
    const attempts = await request(`/document-delivery-attempts?deliveryType=quote&recordId=${quote.id}`);
    assert.equal(attempts.status, 200);
    assert.equal(attempts.body.length, 1);
  } finally {
    setDocumentEmailProviderForTests(null);
  }
});

test("invoice send endpoint sends the linked PDF once and accepts an idempotent retry", async () => {
  const quote = await create();
  const token = await share(quote.id);
  const page = await request(`/public/quotes/${token}`);
  const accepted = await request(`/public/quotes/${token}`, "POST", {
    action: "accept", revision: page.body.revision,
  });
  assert.equal(accepted.status, 200);
  const job = await request(`/quotes/${quote.id}/convert-job`, "POST", {
    scheduledAt: "2026-12-11T09:00:00.000Z",
  });
  assert.equal(job.status, 200);
  const invoice = await request(`/quotes/${quote.id}/convert-invoice`, "POST");
  assert.equal(invoice.status, 200);
  assert.equal(invoice.body.contactId, fictionalContactId);

  const calls: string[] = [];
  setDocumentEmailProviderForTests(async (input) => {
    calls.push(input.to);
    return { status: "accepted", providerMessageId: "mock-route-invoice-1" };
  });
  const body = {
    idempotencyKey: "fixture-route-invoice-send-0001",
    recipient: "fictional.customer@example.invalid",
    subject: "Fictional invoice",
    message: "Please review this fictional invoice.",
    attachmentName: `invoice-${invoice.body.invoiceNumber.replace(/\s+/g, "-").toLowerCase()}.pdf`,
    attachmentBase64: Buffer.from("%PDF-1.4 fictional invoice").toString("base64"),
  };
  try {
    const first = await request(`/invoices/${invoice.body.id}/send`, "POST", body);
    assert.equal(first.status, 200);
    assert.equal(first.body.status, "accepted");
    assert.equal(first.body.invoiceId, invoice.body.id);
    const [storedInvoice] = await db.select().from(invoicesTable).where(eq(invoicesTable.id, invoice.body.id));
    assert.equal(storedInvoice.status, "sent");
    assert.equal(storedInvoice.contactId, fictionalContactId);

    const retry = await request(`/invoices/${invoice.body.id}/send`, "POST", body);
    assert.equal(retry.status, 200);
    assert.equal(retry.body.id, first.body.id);
    assert.equal(calls.length, 1, "Retrying after a lost response must not send the invoice twice.");
    const changedRetry = await request(`/invoices/${invoice.body.id}/send`, "POST", {
      ...body, subject: "Changed after confirmation.",
    });
    assert.equal(changedRetry.status, 409);
    const duplicate = await request(`/invoices/${invoice.body.id}/send`, "POST", {
      ...body, idempotencyKey: "fixture-route-invoice-send-0002",
    });
    assert.equal(duplicate.status, 409);
    assert.equal(calls.length, 1);
  } finally {
    setDocumentEmailProviderForTests(null);
  }
});

test("approved inbox reply validates recipient and persists the mock provider outcome", async () => {
  const [thread] = await db.insert(emailThreadsTable).values({
    fromEmail: "fictional.customer@example.invalid",
    fromName: "Test customer",
    subject: "Fictional question",
    bodyText: "Could you confirm the deposit?",
    aiReply: "The deposit is recorded in the quote.",
    contactId: fictionalContactId,
    status: "pending",
  }).returning();
  emailThreadIds.push(thread.id);
  const calls: string[] = [];
  setDocumentEmailProviderForTests(async (input) => {
    calls.push(input.to);
    return { status: "accepted", providerMessageId: "mock-route-reply-1" };
  });
  const body = { idempotencyKey: "fixture-inbox-reply-send-0001" };
  try {
    const first = await request(`/email-threads/${thread.id}/approve`, "POST", body);
    assert.equal(first.status, 200);
    assert.equal(first.body.status, "accepted");
    assert.equal(first.body.recipient, thread.fromEmail);
    assert.equal(calls.length, 1);
    const [saved] = await db.select().from(emailThreadsTable).where(eq(emailThreadsTable.id, thread.id));
    assert.equal(saved.status, "sent");

    const duplicate = await request(`/email-threads/${thread.id}/approve`, "POST", body);
    assert.equal(duplicate.status, 409);
    assert.equal(calls.length, 1);
    const attempts = await request(`/document-delivery-attempts?deliveryType=email_reply&recordId=${thread.id}`);
    assert.equal(attempts.status, 200);
    assert.equal(attempts.body.length, 1);
  } finally {
    setDocumentEmailProviderForTests(null);
  }
});

test("inbox reply with invalid recipient is rejected before provider delivery", async () => {
  const [thread] = await db.insert(emailThreadsTable).values({
    fromEmail: "not-a-valid-address",
    fromName: "Test customer",
    subject: "Invalid address fixture",
    aiReply: "This reply must not be sent.",
    status: "pending",
  }).returning();
  emailThreadIds.push(thread.id);
  let providerCalls = 0;
  setDocumentEmailProviderForTests(async () => {
    providerCalls += 1;
    return { status: "accepted", providerMessageId: "should-not-be-used" };
  });
  try {
    const result = await request(`/email-threads/${thread.id}/approve`, "POST", {
      idempotencyKey: "fixture-invalid-email-send-0001",
    });
    assert.equal(result.status, 400);
    assert.match(result.body.error, /valid customer email/i);
    assert.equal(providerCalls, 0);
    const [saved] = await db.select().from(emailThreadsTable).where(eq(emailThreadsTable.id, thread.id));
    assert.equal(saved.status, "pending");
  } finally {
    setDocumentEmailProviderForTests(null);
  }
});

test("Tradify customer import preview maps fictional contact fields without writing records", async () => {
  const csv = [
    "Customer Name,Contact Name,Mobile Number,Email Address,Physical Address Street,Physical Address City,Physical Address Postal Code,Note [Gate Code]",
    "Fictional Import Ltd,Pat Example,+447700900123,import@example.invalid,1 Example Lane,Testville,AB1 2CD,Side entrance",
  ].join("\n");
  const before = await db.select({ id: contactsTable.id }).from(contactsTable);
  const preview = await csvRequest("/imports/tradify/customers?preview=true", csv);
  assert.equal(preview.status, 200);
  assert.equal(preview.body.kind, "customers");
  assert.equal(preview.body.totalRows, 1);
  assert.equal(preview.body.validRows, 1);
  assert.equal(preview.body.sample[0].customerName, "Fictional Import Ltd");
  assert.equal(preview.body.sample[0].contactName, "Pat Example");
  assert.equal(preview.body.sample[0].email, "import@example.invalid");
  assert.equal(preview.body.sample[0].address, "1 Example Lane, Testville, AB1 2CD");
  const after = await db.select({ id: contactsTable.id }).from(contactsTable);
  assert.equal(after.length, before.length, "Preview must not insert or update records.");

  const invalid = await csvRequest("/imports/tradify/customers", "Wrong Header,Phone\nNo Customer,07000000000");
  assert.equal(invalid.status, 400);
  assert.match(invalid.body.error, /No records were changed/);
});

test("Tradify customer and site imports preserve fictional customer association", async () => {
  const customers = await csvRequest(
    "/imports/tradify/customers",
    "Customer Name,Contact Name,Mobile Number,Email Address,Physical Address Street,Physical Address City,Physical Address Postal Code\nFictional Import Ltd,Pat Example,+447700900123,import@example.invalid,1 Example Lane,Testville,AB1 2CD",
  );
  assert.equal(customers.status, 200);
  assert.equal(customers.body.created, 1);
  assert.equal(customers.body.updated, 0);
  assert.equal(customers.body.skipped, 0);
  const [contact] = await db.select().from(contactsTable).where(eq(contactsTable.name, "Fictional Import Ltd"));
  assert.ok(contact);
  importedContactIds.push(contact.id);

  const sites = await csvRequest(
    "/imports/tradify/sites",
    "Customer Name,Site Name,Physical Address Street,Physical Address City,Physical Address Postal Code,Phone\nFictional Import Ltd,Workshop,9 Workshop Way,Testville,AB1 2EF,+447700900124",
  );
  assert.equal(sites.status, 200);
  assert.equal(sites.body.created, 1);
  assert.equal(sites.body.updated, 0);
  assert.equal(sites.body.skipped, 0);
  const [site] = await db.select().from(contactSitesTable).where(eq(contactSitesTable.contactId, contact.id));
  assert.ok(site);
  importedSiteIds.push(site.id);
  assert.equal(site.name, "Workshop");
  assert.equal(site.addressStreet, "9 Workshop Way");
  assert.equal(site.postcode, "AB1 2EF");
  assert.equal(site.source, "tradify");
});

test("concurrent manual invoices have distinct final references and persisted canonical amounts", async () => {
  const body = {
    clientName: "Test customer", contactId: fictionalContactId,
    issueDate: "2099-06-01", dueDate: "2099-06-30", vatPercent: 20,
    lineItems: [{ name: "Fictional fitting", quantity: 1.5, unit: "each", unitPrice: 25.55, total: 1 }],
    subtotal: 1, vatAmount: 0, total: 1,
  };
  const results = await Promise.all([request("/invoices", "POST", body), request("/invoices", "POST", body)]);
  for (const result of results) if (result.status === 201) invoiceIds.push(result.body.id);
  for (const result of results) {
    assert.equal(result.status, 201, JSON.stringify(result.body));
    assert.match(result.body.invoiceNumber, /^INV-\d+$/);
    assert.equal(result.body.subtotal, 38.33);
    assert.equal(result.body.vatAmount, 7.67);
    assert.equal(result.body.total, 46);
    const reopened = await request(`/invoices/${result.body.id}`);
    assert.equal(reopened.status, 200);
    assert.equal(reopened.body.total, 46);
    assert.equal(reopened.body.lineItems[0].total, 38.33);
    assert.equal(reopened.body.contactId, fictionalContactId);
  }
  assert.notEqual(results[0].body.invoiceNumber, results[1].body.invoiceNumber);
  const invalid = await request("/invoices", "POST", {
    ...body, lineItems: [{ ...body.lineItems[0], name: "" }],
  });
  assert.equal(invalid.status, 400);
  assert.match(invalid.body.error, /description/i);
});

test("failed first email attempt cannot mask a later accepted attempt", async () => {
  const quote = await create();
  const input = {
    deliveryType: "quote" as const, quoteId: quote.id, quoteRevision: quote.revision,
    recipient: "fictional.customer@example.invalid", subject: "Fictional retry fixture",
    message: "Fictional retry test only.", attachmentName: "quote-retry.pdf",
    attachmentBase64: Buffer.from("%PDF-1.4 fictional fixture").toString("base64"),
    companyName: "CREWON Fictional Fixture Company",
  };
  let calls = 0;
  setDocumentEmailProviderForTests(async () => {
    calls++;
    return calls === 1 ? { status: "failed", error: "Fictional rejection" } :
      { status: "accepted", providerMessageId: "fixture-retry-accepted" };
  });
  try {
    const failed = await createAndSendDeliveryAttempt({ ...input, idempotencyKey: "fixture-retry-first-failed" });
    assert.equal(failed.status, "failed");
    const accepted = await createAndSendDeliveryAttempt({ ...input, idempotencyKey: "fixture-retry-second-accepted" });
    assert.equal(accepted.status, "accepted");
    await assert.rejects(
      () => createAndSendDeliveryAttempt({ ...input, idempotencyKey: "fixture-retry-third-blocked" }),
      DeliveryConflictError,
    );
    assert.equal(calls, 2);
  } finally {
    setDocumentEmailProviderForTests(null);
  }
});
