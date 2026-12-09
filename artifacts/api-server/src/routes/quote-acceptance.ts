import { Router, type Request, type Response } from "express";
import { requireSingleCompanyPilot } from "../lib/single-company-pilot";
import { eq, sql } from "drizzle-orm";
import { Resend } from "resend";
import { db, quotesTable, jobsTable, companiesTable } from "@workspace/db";
import {
  CreateQuoteAcceptanceLinkResponse, GetPublicQuoteParams, RespondToPublicQuoteBody,
  type QuoteWorkflow,
} from "@workspace/api-zod";
import { QuoteError, quoteId } from "../lib/quote-workflow";
import { assertShareable, newAcceptanceToken, publicQuote, quoteExpired, tokenHash } from "../lib/quote-acceptance";

const guarded = (fn: (req: Request, res: Response) => Promise<void>) => async (req: Request, res: Response) => {
  res.set("Cache-Control", "no-store").set("Referrer-Policy", "no-referrer").set("X-Robots-Tag", "noindex, nofollow");
  try { await fn(req, res); }
  catch (e) { if (e instanceof QuoteError) { res.status(e.status).json({ error: e.message }); return; } throw e; }
};

const money = (value: number) => new Intl.NumberFormat("en-GB", { style: "currency", currency: "GBP" }).format(value);
async function deliverDecisionNotification(quoteIdValue: number): Promise<void> {
  const [q] = await db.select().from(quotesTable).where(eq(quotesTable.id, quoteIdValue));
  if (!q || !["accepted", "declined"].includes(q.status) || !q.respondedAt) return;
  const claimed = await db.update(quotesTable).set({ responseNotificationStatus: "sending", responseNotificationError: null })
    .where(sql`${quotesTable.id} = ${q.id} AND ${quotesTable.responseNotificationStatus} IN ('pending', 'failed')`).returning();
  if (!claimed.length) return;
  let recipient = "";
  const fail = async (status: "failed" | "unknown", message: string) => {
    await db.update(quotesTable).set({
      responseNotificationStatus: status, responseNotificationError: message,
      responseNotificationRecipient: recipient || null,
    }).where(eq(quotesTable.id, q.id));
  };
  try {
    const snapshot = q.companySnapshot && typeof q.companySnapshot === "object" ? q.companySnapshot as Record<string, unknown> : {};
    const companyId = Number(snapshot.id);
    const [company] = Number.isSafeInteger(companyId) && companyId > 0
      ? await db.select().from(companiesTable).where(eq(companiesTable.id, companyId))
      : await db.select().from(companiesTable).limit(1);
    recipient = company?.email?.trim() || "";
    if (!recipient || !process.env.RESEND_API_KEY || !process.env.RESEND_FROM_EMAIL) {
      await fail("failed", "Quote notification email is not configured. Set a company email and connect Resend with a verified sender.");
      return;
    }
    const workflow = q.workflow as QuoteWorkflow;
    const action = q.status === "accepted" ? "accepted" : "declined";
    const reason = q.responseReason?.trim() || "";
    const subject = `Quote Q-${q.id} ${action}: ${workflow.customerName}`;
    const body = [
      `Customer: ${workflow.customerName}`,
      `Quote: Q-${q.id} — ${q.title}`,
      `Amount: ${money(Number(q.totalIncVat ?? q.grandTotal))}`,
      `Decision: ${action}`,
      `Recorded: ${q.respondedAt.toISOString()}`,
      ...(reason ? [`Reason: ${reason}`] : []),
    ].join("\n");
    const result = await new Resend(process.env.RESEND_API_KEY).emails.send({
      from: `${company?.name || "CREWON"} <${process.env.RESEND_FROM_EMAIL}>`,
      to: [recipient], subject, text: body,
    });
    if (result.error) {
      await fail("failed", "Resend rejected the quote notification. Check the recipient and verified sender, then retry.");
    } else if (!result.data?.id) {
      await fail("unknown", "The email provider did not confirm whether it accepted this notification. Check Resend before retrying.");
    } else {
      await db.update(quotesTable).set({
        responseNotificationStatus: "sent", responseNotificationError: null,
        responseNotificationRecipient: recipient, responseNotificationSentAt: new Date(),
      }).where(eq(quotesTable.id, q.id));
    }
  } catch {
    await fail("unknown", "The email result could not be confirmed. Check Resend before retrying to avoid duplicate notifications.");
  }
}
export const quoteSharingRouter = Router();
export const publicQuoteRouter = Router();

// Creating and rotating client links is private business data. Never select an
// arbitrary tenant in the current shared-login pilot. Public acceptance links
// use unguessable tokens and are deliberately not subject to this private guard.
quoteSharingRouter.use(requireSingleCompanyPilot);

quoteSharingRouter.post("/quotes/:id/acceptance-link", guarded(async (req, res) => {
  const id = quoteId(req.params.id);
  const token = newAcceptanceToken();
  const revision = await db.transaction(async tx => {
    await tx.execute(sql`SELECT id FROM quotes WHERE id = ${id} FOR UPDATE`);
    const [q] = await tx.select().from(quotesTable).where(eq(quotesTable.id, id));
    if (!q) throw new QuoteError("Quote not found.", 404);
    assertShareable(q);
    publicQuote(q); // Refuse to share inconsistent commercial totals.
    const [updated] = await tx.update(quotesTable).set({
      acceptanceTokenHash: tokenHash(token), sharedAt: new Date(),
      respondedAt: null, changeRequest: null, revision: q.revision + 1,
      responseAction: null, responseReason: null, responseRevision: null,
      responseNotificationStatus: "not_sent", responseNotificationError: null,
      responseNotificationRecipient: null, responseNotificationSentAt: null,
    }).where(eq(quotesTable.id, id)).returning({ revision: quotesTable.revision });
    return updated.revision;
  });
  res.json(CreateQuoteAcceptanceLinkResponse.parse({ path: `/quote/accept/${token}`, revision }));
}));

function parseToken(req: Request) {
  const p = GetPublicQuoteParams.safeParse(req.params);
  if (!p.success) throw new QuoteError("This quote link is invalid or no longer available.", 404);
  return tokenHash(p.data.token);
}
publicQuoteRouter.get("/public/quotes/:token", guarded(async (req, res) => {
  const [q] = await db.select().from(quotesTable).where(eq(quotesTable.acceptanceTokenHash, parseToken(req)));
  if (!q?.workflow || !["reviewed", "accepted", "declined", "changes_requested"].includes(q.status)) throw new QuoteError("This quote link is invalid or no longer available.", 404);
  res.json(publicQuote(q));
}));
publicQuoteRouter.post("/public/quotes/:token", guarded(async (req, res) => {
  const hash = parseToken(req);
  const parsed = RespondToPublicQuoteBody.safeParse(req.body);
  if (!parsed.success) throw new QuoteError("Enter a valid quote response.", 400);
  const { action, revision } = parsed.data;
  const message = parsed.data.message?.trim();
  if (action === "request_changes" && !message) throw new QuoteError("Describe the changes you would like.", 400);
  const result = await db.transaction(async tx => {
    // Lock by token before reading so edits, revocations and competing responses serialize.
    await tx.execute(sql`SELECT id FROM quotes WHERE acceptance_token_hash = ${hash} FOR UPDATE`);
    const [q] = await tx.select().from(quotesTable).where(eq(quotesTable.acceptanceTokenHash, hash));
    if (!q?.workflow) throw new QuoteError("This quote link is invalid or no longer available.", 404);
    if (q.respondedAt && q.responseRevision === revision && q.responseAction === action) {
      return { quote: q, notify: false };
    }
    if (q.status !== "reviewed") throw new QuoteError("A response has already been recorded. Reload to see it.", 409);
    if (q.revision !== revision) throw new QuoteError("This quote has changed. Reload before responding.", 409);
    if (quoteExpired(q.workflow as QuoteWorkflow)) throw new QuoteError("This quote has expired. Contact the contractor for an updated quote.", 409);
    assertShareable(q);
    publicQuote(q);
    const respondedAt = new Date();
    const history = Array.isArray(q.responseHistory) ? q.responseHistory : [];
    const [updated] = await tx.update(quotesTable).set({
      status: action === "accept" ? "accepted" : action === "decline" ? "declined" : "changes_requested",
      acceptedAt: action === "accept" ? new Date() : null,
      respondedAt, responseAction: action, responseReason: action === "decline" ? message || null : null,
      responseRevision: revision,
      responseHistory: [...history, { action, reason: action === "decline" ? message || null : null, revision, respondedAt: respondedAt.toISOString() }],
      responseNotificationStatus: action === "accept" || action === "decline" ? "pending" : "not_sent",
      responseNotificationError: null, responseNotificationRecipient: null, responseNotificationSentAt: null,
      changeRequest: action === "request_changes" ? message : null,
      revision: q.revision + 1,
    }).where(eq(quotesTable.id, q.id)).returning();
    if (action === "accept" && updated.jobId && updated.totalIncVat !== null) {
      await tx.update(jobsTable).set({ estimatedValue: updated.totalIncVat }).where(eq(jobsTable.id, updated.jobId));
    }
    return { quote: updated, notify: action === "accept" || action === "decline" };
  });
  if (result.notify) await deliverDecisionNotification(result.quote.id);
  const [fresh] = await db.select().from(quotesTable).where(eq(quotesTable.id, result.quote.id));
  res.json(publicQuote(fresh ?? result.quote));
}));

quoteSharingRouter.post("/quotes/:id/response-notification/retry", guarded(async (req, res): Promise<void> => {
  const id = quoteId(req.params.id);
  const [quote] = await db.select().from(quotesTable).where(eq(quotesTable.id, id));
  if (!quote) throw new QuoteError("Quote not found.", 404);
  if (!["accepted", "declined"].includes(quote.status) ||
      !["pending", "failed"].includes(quote.responseNotificationStatus)) {
    throw new QuoteError("This notification is already sent or its delivery is uncertain. Check Resend before retrying.", 409);
  }
  await deliverDecisionNotification(id);
  const [updated] = await db.select().from(quotesTable).where(eq(quotesTable.id, id));
  if (!updated) throw new QuoteError("Quote not found.", 404);
  const { acceptanceTokenHash: _privateToken, ...safe } = updated;
  res.json(safe);
}));
