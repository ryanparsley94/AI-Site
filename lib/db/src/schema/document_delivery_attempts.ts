import { pgTable, text, serial, timestamp, integer, uniqueIndex, index } from "drizzle-orm/pg-core";

/**
 * Durable record of a human-approved outbound email. The PDF bytes are sent
 * directly to the provider and are never persisted in this table.
 */
export const documentDeliveryAttemptsTable = pgTable("document_delivery_attempts", {
  id: serial("id").primaryKey(),
  deliveryType: text("delivery_type").notNull(), // quote | invoice | email_reply
  quoteId: integer("quote_id"),
  invoiceId: integer("invoice_id"),
  emailThreadId: integer("email_thread_id"),
  quoteRevision: integer("quote_revision"),
  idempotencyKey: text("idempotency_key").notNull(),
  recipient: text("recipient").notNull(),
  subject: text("subject").notNull(),
  message: text("message").notNull(),
  attachmentName: text("attachment_name"),
  providerMessageId: text("provider_message_id"),
  status: text("status").notNull().default("queued"), // queued | sending | accepted | delivered | failed | unknown
  error: text("error"),
  acceptedAt: timestamp("accepted_at", { withTimezone: true }),
  deliveredAt: timestamp("delivered_at", { withTimezone: true }),
  createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
}, table => [
  uniqueIndex("document_delivery_idempotency_key_idx").on(table.idempotencyKey),
  index("document_delivery_quote_idx").on(table.quoteId, table.createdAt),
  index("document_delivery_invoice_idx").on(table.invoiceId, table.createdAt),
  index("document_delivery_thread_idx").on(table.emailThreadId, table.createdAt),
  index("document_delivery_provider_message_idx").on(table.providerMessageId),
]);
