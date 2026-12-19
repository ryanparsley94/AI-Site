import { and, eq, inArray } from "drizzle-orm";
import { Resend } from "resend";
import { db, documentDeliveryAttemptsTable } from "@workspace/db";

export type DeliveryType = "quote" | "invoice" | "email_reply";
export type DeliveryStatus = "queued" | "sending" | "accepted" | "delivered" | "failed" | "unknown";

export interface DeliveryEmailInput {
  deliveryType: DeliveryType;
  quoteId?: number;
  invoiceId?: number;
  emailThreadId?: number;
  quoteRevision?: number;
  idempotencyKey: string;
  recipient: string;
  subject: string;
  message: string;
  attachmentName?: string;
  attachmentBase64?: string;
  companyName: string;
}

export interface ProviderEmailInput {
  from: string;
  to: string;
  subject: string;
  message: string;
  attachmentName?: string;
  attachmentBase64?: string;
}

export type ProviderEmailResult =
  | { status: "accepted"; providerMessageId: string }
  | { status: "failed"; error: string }
  | { status: "unknown"; error: string };

export class DeliveryConflictError extends Error {
  constructor(message: string, public readonly attempt?: typeof documentDeliveryAttemptsTable.$inferSelect) {
    super(message);
    this.name = "DeliveryConflictError";
  }
}

const EMAIL_RE = /^[^\s@<>(),;]+@[^\s@<>(),;]+\.[^\s@<>(),;]+$/;
const MAX_ATTACHMENT_BYTES = 8 * 1024 * 1024;
const ACTIVE_STATUSES: DeliveryStatus[] = ["queued", "sending", "accepted", "delivered", "unknown"];

export function validateSingleEmail(value: string): boolean {
  return value.length <= 320 && EMAIL_RE.test(value.trim());
}

export function getResendReadiness() {
  const missing: string[] = [];
  if (!process.env.RESEND_API_KEY) missing.push("RESEND_API_KEY");
  if (!process.env.RESEND_FROM_EMAIL) missing.push("RESEND_FROM_EMAIL");
  return {
    configured: missing.length === 0,
    missing,
    webhookConfigured: Boolean(process.env.RESEND_WEBHOOK_SECRET),
  };
}

function validatePayload(input: DeliveryEmailInput): string | null {
  if (!validateSingleEmail(input.recipient)) return "Enter one valid recipient email address.";
  if (!input.subject.trim() || input.subject.length > 200) return "Enter a subject of 1–200 characters.";
  if (!input.message.trim() || input.message.length > 20_000) return "Enter a message of 1–20,000 characters.";
  if (!/^[a-zA-Z0-9._-]{1,120}\.pdf$/.test(input.attachmentName ?? "")) {
    if (input.deliveryType !== "email_reply") return "A PDF attachment is required.";
    if (input.attachmentName) return "The reply attachment name is invalid.";
  }
  if (input.attachmentBase64) {
    if (!/^[A-Za-z0-9+/]+={0,2}$/.test(input.attachmentBase64)) return "The PDF attachment is invalid.";
    if (Buffer.byteLength(input.attachmentBase64, "base64") > MAX_ATTACHMENT_BYTES) return "The PDF is too large to email.";
  } else if (input.deliveryType !== "email_reply") {
    return "A PDF attachment is required.";
  }
  if (!/^[a-zA-Z0-9_-]{16,100}$/.test(input.idempotencyKey)) return "The send confirmation token is invalid.";
  return null;
}

let testProvider: ((input: ProviderEmailInput) => Promise<ProviderEmailResult>) | null = null;

/** Test-only seam: automated tests inject a fake and never call Resend. */
export function setDocumentEmailProviderForTests(
  provider: ((input: ProviderEmailInput) => Promise<ProviderEmailResult>) | null,
) {
  testProvider = provider;
}

async function sendWithResend(input: ProviderEmailInput): Promise<ProviderEmailResult> {
  const readiness = getResendReadiness();
  if (!readiness.configured) {
    return {
      status: "failed",
      error: `Email is not configured. Add ${readiness.missing.join(" and ")} in Replit Secrets, then verify the sender domain in Resend.`,
    };
  }
  try {
    const result = await new Resend(process.env.RESEND_API_KEY).emails.send({
      from: `${input.from}`,
      to: [input.to],
      subject: input.subject,
      text: input.message,
      ...(input.attachmentBase64 && input.attachmentName
        ? { attachments: [{ filename: input.attachmentName, content: input.attachmentBase64 }] }
        : {}),
    });
    if (result.error) {
      return { status: "failed", error: "Resend rejected the email. Check the recipient and verified sender before retrying." };
    }
    if (!result.data?.id) {
      return { status: "unknown", error: "The provider response did not confirm acceptance. Check Resend before retrying." };
    }
    return { status: "accepted", providerMessageId: result.data.id };
  } catch {
    return { status: "unknown", error: "The provider result could not be confirmed. Check Resend before retrying to avoid duplicates." };
  }
}

function entityClause(input: DeliveryEmailInput) {
  if (input.deliveryType === "quote" && input.quoteId) return eq(documentDeliveryAttemptsTable.quoteId, input.quoteId);
  if (input.deliveryType === "invoice" && input.invoiceId) return eq(documentDeliveryAttemptsTable.invoiceId, input.invoiceId);
  if (input.deliveryType === "email_reply" && input.emailThreadId) return eq(documentDeliveryAttemptsTable.emailThreadId, input.emailThreadId);
  throw new Error("The email is not linked to a supported record.");
}

export async function createAndSendDeliveryAttempt(input: DeliveryEmailInput) {
  const validationError = validatePayload(input);
  if (validationError) throw new DeliveryConflictError(validationError);

  const [sameKey] = await db.select().from(documentDeliveryAttemptsTable)
    .where(eq(documentDeliveryAttemptsTable.idempotencyKey, input.idempotencyKey));
  if (sameKey) {
    const sameRequest =
      sameKey.deliveryType === input.deliveryType &&
      sameKey.quoteId === (input.quoteId ?? null) &&
      sameKey.invoiceId === (input.invoiceId ?? null) &&
      sameKey.emailThreadId === (input.emailThreadId ?? null) &&
      sameKey.quoteRevision === (input.quoteRevision ?? null) &&
      sameKey.recipient.toLowerCase() === input.recipient.trim().toLowerCase() &&
      sameKey.subject === input.subject.trim() &&
      sameKey.message === input.message &&
      sameKey.attachmentName === (input.attachmentName ?? null);
    if (!sameRequest) {
      throw new DeliveryConflictError("This confirmation token was already used for a different email.", sameKey);
    }
    return sameKey;
  }

  const clause = entityClause(input);
  const [previous] = await db.select().from(documentDeliveryAttemptsTable)
    .where(and(
      eq(documentDeliveryAttemptsTable.deliveryType, input.deliveryType),
      clause,
      inArray(documentDeliveryAttemptsTable.status, ACTIVE_STATUSES),
      ...(input.quoteRevision === undefined ? [] : [eq(documentDeliveryAttemptsTable.quoteRevision, input.quoteRevision)]),
    ))
    .orderBy(documentDeliveryAttemptsTable.createdAt)
    .limit(1);
  if (previous && ACTIVE_STATUSES.includes(previous.status as DeliveryStatus)) {
    throw new DeliveryConflictError(
      previous.status === "unknown"
        ? "A previous send may have reached the customer. Check the provider before trying again."
        : "An email for this record is already queued or accepted. Check its delivery status before sending again.",
      previous,
    );
  }

  let attempt: typeof documentDeliveryAttemptsTable.$inferSelect;
  try {
    [attempt] = await db.insert(documentDeliveryAttemptsTable).values({
      deliveryType: input.deliveryType,
      quoteId: input.quoteId ?? null,
      invoiceId: input.invoiceId ?? null,
      emailThreadId: input.emailThreadId ?? null,
      quoteRevision: input.quoteRevision ?? null,
      idempotencyKey: input.idempotencyKey,
      recipient: input.recipient.trim(),
      subject: input.subject.trim(),
      message: input.message,
      attachmentName: input.attachmentName ?? null,
      status: "queued",
    }).returning();
  } catch (error) {
    if ((error as { code?: string })?.code === "23505") {
      const [duplicate] = await db.select().from(documentDeliveryAttemptsTable)
        .where(eq(documentDeliveryAttemptsTable.idempotencyKey, input.idempotencyKey));
      if (duplicate) return duplicate;
    }
    throw error;
  }

  const readiness = getResendReadiness();
  if (!readiness.configured && !testProvider) {
    const [failed] = await db.update(documentDeliveryAttemptsTable)
      .set({
        status: "failed",
        error: `Email is not configured. Add ${readiness.missing.join(" and ")} in Replit Secrets, then verify the sender domain in Resend.`,
        updatedAt: new Date(),
      })
      .where(eq(documentDeliveryAttemptsTable.id, attempt.id))
      .returning();
    return failed;
  }

  await db.update(documentDeliveryAttemptsTable)
    .set({ status: "sending", updatedAt: new Date() })
    .where(eq(documentDeliveryAttemptsTable.id, attempt.id));

  const providerInput: ProviderEmailInput = {
    from: `${input.companyName} <${process.env.RESEND_FROM_EMAIL ?? "unconfigured@example.invalid"}>`,
    to: input.recipient.trim(),
    subject: input.subject.trim(),
    message: input.message,
    ...(input.attachmentName && input.attachmentBase64
      ? { attachmentName: input.attachmentName, attachmentBase64: input.attachmentBase64 }
      : {}),
  };
  const result = await (testProvider ?? sendWithResend)(providerInput);
  const [updated] = await db.update(documentDeliveryAttemptsTable)
    .set({
      status: result.status,
      providerMessageId: result.status === "accepted" ? result.providerMessageId : null,
      error: result.status === "accepted" ? null : result.error,
      acceptedAt: result.status === "accepted" ? new Date() : null,
      updatedAt: new Date(),
    })
    .where(eq(documentDeliveryAttemptsTable.id, attempt.id))
    .returning();
  return updated;
}

export async function markDeliveryAttemptFromWebhook(
  providerMessageId: string,
  eventType: string,
  occurredAt = new Date(),
) {
  const status: DeliveryStatus | null =
    eventType === "email.delivered" ? "delivered" :
    ["email.bounced", "email.complained", "email.failed"].includes(eventType) ? "failed" :
    null;
  if (!status) return false;

  const [attempt] = await db.select().from(documentDeliveryAttemptsTable)
    .where(eq(documentDeliveryAttemptsTable.providerMessageId, providerMessageId));
  if (!attempt) return false;
  const terminal = ["delivered", "failed"].includes(attempt.status);
  if (terminal) return true;
  await db.update(documentDeliveryAttemptsTable).set({
    status,
    deliveredAt: status === "delivered" ? occurredAt : null,
    error: status === "failed" ? `Resend reported ${eventType}.` : null,
    updatedAt: new Date(),
  }).where(eq(documentDeliveryAttemptsTable.id, attempt.id));
  return true;
}

export async function listDocumentDeliveryAttempts(filters: {
  deliveryType: DeliveryType;
  recordId: number;
}) {
  const clause = filters.deliveryType === "quote"
    ? eq(documentDeliveryAttemptsTable.quoteId, filters.recordId)
    : filters.deliveryType === "invoice"
      ? eq(documentDeliveryAttemptsTable.invoiceId, filters.recordId)
      : eq(documentDeliveryAttemptsTable.emailThreadId, filters.recordId);
  const rows = await db.select().from(documentDeliveryAttemptsTable)
    .where(and(eq(documentDeliveryAttemptsTable.deliveryType, filters.deliveryType), clause))
    .orderBy(documentDeliveryAttemptsTable.createdAt);
  const staleAt = Date.now() - 120_000;
  return Promise.all(rows.map(async row => {
    if (["queued", "sending"].includes(row.status) && row.updatedAt.getTime() < staleAt) {
      const [unknown] = await db.update(documentDeliveryAttemptsTable).set({
        status: "unknown",
        error: "Sending was interrupted. Check Resend before retrying to avoid duplicates.",
        updatedAt: new Date(),
      }).where(and(
        eq(documentDeliveryAttemptsTable.id, row.id),
        inArray(documentDeliveryAttemptsTable.status, ["queued", "sending"]),
      )).returning();
      return unknown ?? row;
    }
    return row;
  }));
}

export async function getAttemptByIdempotencyKey(idempotencyKey: string) {
  const [row] = await db.select().from(documentDeliveryAttemptsTable)
    .where(eq(documentDeliveryAttemptsTable.idempotencyKey, idempotencyKey));
  return row ?? null;
}
