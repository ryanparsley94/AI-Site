import assert from "node:assert/strict";
import { test, before, after } from "node:test";
import express from "express";
import { eq, inArray } from "drizzle-orm";
import { db, quotesTable, quoteVersionsTable, invoicesTable, jobsTable, companiesTable, pool } from "@workspace/db";
import { blankQuoteWorkflow, calculateQuote } from "@workspace/api-zod";
import { financialFields } from "../src/lib/quote-workflow";
import { quoteSharingRouter, publicQuoteRouter } from "../src/routes/quote-acceptance";
import quotesRouter from "../src/routes/quotes";
import { adminOnly } from "../src/lib/adminAuth";
import { assertVerifiedDisposableFixtureDatabase } from "./assert-disposable-fixture-db";

const ids: number[] = [];
const jobIds: number[] = [];
const invoiceIds: number[] = [];
let fictionalCompanyId: number | null = null;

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
  }>(`
    SELECT (SELECT count(*)::int FROM companies) AS companies,
           (SELECT count(*)::int FROM contacts) AS contacts,
           (SELECT count(*)::int FROM quotes) AS quotes,
           (SELECT count(*)::int FROM jobs) AS jobs,
           (SELECT count(*)::int FROM invoices) AS invoices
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
});

const fixture = express();
fixture.use(express.json());
fixture.use("/api", publicQuoteRouter);
// Test harness only: never changes the production app's authentication.
fixture.use("/api", quoteSharingRouter, quotesRouter);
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
  Object.assign(w, { customerName: "Test customer", customerPhone: "07000000000", siteAddress: "Test site", scope: "Install test fitting",
    paymentTerms: "Balance on completion", validUntil: "2099-12-31" });
  w.sections[0].items = [{ id: "fixture-line", type: "materials", description: "Test fitting", quantity: 2,
    unit: "item", costPrice: 3.25, sellPrice: 10, source: "PRIVATE SUPPLIER", sourceUrl: "https://private.invalid" }];
  w.deposit = { mode: "percentage", value: 25 };
  const [q] = await db.insert(quotesTable).values({
    title: "Acceptance integration fixture", status: "reviewed", workflow: w, ...financialFields(w),
    companySnapshot: { id: fictionalCompanyId, name: "CREWON Fictional Fixture Company", phone: "07000000000", timezone: "Europe/London",
      createdAt: new Date().toISOString(), email: "test@example.invalid", privateKey: "NEVER EXPOSE" },
  }).returning();
  ids.push(q.id);
  return q;
}
async function request(path: string, method = "GET", body?: unknown) {
  const r = await fetch(`${origin()}${path}`, { method, headers: { "Content-Type": "application/json" },
    signal: AbortSignal.timeout(10000),
    ...(body !== undefined ? { body: JSON.stringify(body) } : {}) });
  return { status: r.status, body: await r.json(), headers: r.headers };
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
