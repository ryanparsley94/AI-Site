/**
 * Read-only, review-first candidate engine for trades quote follow-ups.
 *
 * A share-link timestamp does NOT prove an email/SMS was actually delivered.
 * Candidates are suggestions, NOT queued sends or reminders.
 * No recipient is inferred from a matching name; a linked contact ID is required.
 */
export type QuoteFollowUpSource = {
  id: number;
  title: string;
  status: string;
  sharedAt?: string | Date | null;
  respondedAt?: string | Date | null;
  contactId?: number | null;
  workflow?: {
    customerName?: string | null;
    customerEmail?: string | null;
    validUntil?: string | null;
  } | null;
};

export type FollowUpStage = "gentle" | "questions" | "last-check";

export type QuoteFollowUp = {
  quoteId: number;
  title: string;
  contactId: number | null;
  customerName: string;
  email: string | null;
  daysSinceLinkCreated: number;
  stage: FollowUpStage;
  headline: string;
  suggestedMessage: string;
  needsContactReview: boolean;
};

const DAY = 86_400_000;

function londonDayKey(date: Date): string {
  const parts = new Intl.DateTimeFormat("en-GB", {
    timeZone: "Europe/London", year: "numeric", month: "2-digit", day: "2-digit",
  }).formatToParts(date);
  const get = (key: "year" | "month" | "day") =>
    parts.find((part) => part.type === key)?.value ?? "";
  return `${get("year")}-${get("month")}-${get("day")}`;
}

function stageFor(days: number): { stage: FollowUpStage; headline: string } | null {
  if (days >= 10 && days <= 14) return { stage: "last-check", headline: "Final manual follow-up review" };
  if (days >= 5 && days < 10) return { stage: "questions", headline: "Check whether they have questions" };
  if (days >= 2 && days < 5) return { stage: "gentle", headline: "Check the quote was received" };
  return null;
}

function message(stage: FollowUpStage, name: string, title: string) {
  const greeting = name ? `Hi ${name},` : "Hello,";
  const quote = title.trim() || "the electrical work";
  if (stage === "gentle") return `${greeting}\n\nJust checking whether you received the quote for ${quote}. Let me know if you have any questions.\n\nMany thanks`;
  if (stage === "questions") return `${greeting}\n\nI'm following up on the quote for ${quote}. Would you like to discuss anything before deciding? Happy to help.\n\nMany thanks`;
  return `${greeting}\n\nJust checking in one final time about the quote for ${quote}. No pressure at all; if you'd like to go ahead or have any questions, please get in touch.\n\nMany thanks`;
}

export function quoteFollowUpSuggestions(
  quotes: readonly QuoteFollowUpSource[],
  now: Date = new Date(),
): QuoteFollowUp[] {
  if (!Number.isFinite(now.getTime())) return [];
  const today = londonDayKey(now);
  return quotes.flatMap((quote): QuoteFollowUp[] => {
    if (quote.status !== "reviewed" || !quote.sharedAt || quote.respondedAt) return [];
    const sharedAt = new Date(quote.sharedAt);
    if (!Number.isFinite(sharedAt.getTime()) || sharedAt.getTime() > now.getTime()) return [];

    const validUntil = quote.workflow?.validUntil?.trim();
    if (validUntil && (
      !/^\d{4}-\d{2}-\d{2}$/.test(validUntil) ||
      !Number.isFinite(Date.parse(`${validUntil}T00:00:00.000Z`)) ||
      validUntil < today
    )) return [];

    const daysSinceLinkCreated = Math.floor((now.getTime() - sharedAt.getTime()) / DAY);
    const stage = stageFor(daysSinceLinkCreated);
    if (!stage) return [];
    const customerName = quote.workflow?.customerName?.trim() || "";
    const email = quote.workflow?.customerEmail?.trim() || null;
    return [{
      quoteId: quote.id,
      title: quote.title,
      contactId: quote.contactId ?? null,
      customerName,
      email,
      daysSinceLinkCreated,
      ...stage,
      suggestedMessage: message(stage.stage, customerName.split(/\s+/)[0] || "", quote.title),
      needsContactReview: !quote.contactId || !email,
    }];
  }).sort((a, b) =>
    b.daysSinceLinkCreated - a.daysSinceLinkCreated || a.quoteId - b.quoteId,
  );
}
