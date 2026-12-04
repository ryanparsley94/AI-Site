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
    parts.find(part => part.type === key)?.value ?? "";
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
  return quotes.flatMap((q): QuoteFollowUp[] => {
    // Do not chase drafts, completed conversions, rejections or revision requests.
    if (q.status !== "reviewed" || !q.sharedAt || q.respondedAt) return [];
    const date = new Date(q.sharedAt);
    if (!Number.isFinite(date.getTime()) || date.getTime() > now.getTime()) return [];

    const validUntil = q.workflow?.validUntil?.trim();
    // Refuse expired / malformed quote expiry dates rather than risk chasing a stale price.
    if (validUntil && (!/^\d{4}-\d{2}-\d{2}$/.test(validUntil) ||
      !Number.isFinite(Date.parse(`${validUntil}T00:00:00.000Z`)) ||
      validUntil < today)) return [];

    const days = Math.floor((now.getTime() - date.getTime()) / DAY);
    const policy = stageFor(days);
    if (!policy) return [];
    const customerName = q.workflow?.customerName?.trim() || "";
    const email = q.workflow?.customerEmail?.trim() || null;
    // The owner must check the exact contact and delivery before any human send.
    const needsContactReview = !q.contactId || !email;
    return [{
      quoteId: q.id,
      title: q.title,
      contactId: q.contactId ?? null,
      customerName,
      email,
      daysSinceLinkCreated: days,
      ...policy,
      suggestedMessage: message(policy.stage, customerName.split(/\s+/)[0] || "", q.title),
      needsContactReview,
    }];
  }).sort((a, b) =>
    b.daysSinceLinkCreated - a.daysSinceLinkCreated || a.quoteId - b.quoteId,
  );
}
