import { useMemo, useState } from "react";
import { Link } from "wouter";
import { useListQuotes } from "@workspace/api-client-react";
import { ClipboardCheck, Clock3, Copy, FileText, Mail, Search } from "lucide-react";
import { Input } from "@/components/ui/input";
import { Button } from "@/components/ui/button";
import { quoteFollowUpSuggestions } from "@/lib/quote-follow-up-suggestions";

/** Suggestions only: no sending, scheduling, database writes or marketing consent assumptions. */
export default function FollowUps() {
  const query = useListQuotes();
  const [filter, setFilter] = useState("");
  const [copied, setCopied] = useState<number | null>(null);
  const [copyError, setCopyError] = useState(false);

  const candidates = useMemo(
    () => quoteFollowUpSuggestions((query.data ?? []).map((quote) => ({
      id: quote.id,
      title: quote.title,
      status: quote.status ?? "draft",
      sharedAt: quote.sharedAt,
      respondedAt: quote.respondedAt,
      contactId: quote.contactId,
      workflow: quote.workflow ? {
        customerName: quote.workflow.customerName,
        customerEmail: quote.workflow.customerEmail,
        validUntil: quote.workflow.validUntil,
      } : null,
    }))),
    [query.data],
  );

  const shown = candidates.filter((item) =>
    `${item.title} ${item.customerName} ${item.email || ""}`
      .toLowerCase().includes(filter.trim().toLowerCase()),
  );

  const copySuggestion = async (id: number, text: string) => {
    setCopyError(false);
    setCopied(null);
    try {
      await navigator.clipboard.writeText(text);
      setCopied(id);
    } catch {
      setCopyError(true);
    }
  };

  return (
    <main className="mx-auto max-w-5xl space-y-5 px-4 pb-32 pt-5 sm:p-6" data-testid="page-follow-ups">
      <header className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <p className="text-xs font-semibold uppercase tracking-wide text-primary">Sales follow-up</p>
          <h1 className="mt-1 text-2xl font-bold tracking-tight">Quotes to chase</h1>
          <p className="mt-2 text-sm text-muted-foreground">Review unanswered quotes without losing work that could become a booked job.</p>
        </div>
        <Link href="/quotes" className="inline-flex min-h-11 items-center gap-2 rounded-lg bg-primary px-4 text-sm font-semibold text-primary-foreground hover:bg-primary/90">
          <FileText className="h-4 w-4" aria-hidden="true" /> Quote builder
        </Link>
      </header>

      <div role="note" className="rounded-lg border border-border bg-card p-4 text-sm text-muted-foreground" data-testid="followups-not-automatic">
        <strong className="block text-foreground">Review-only mode — nothing is sent automatically.</strong>
        A quote link being created does not prove the customer actually received it. Check delivery, the correct contact, the latest quote and communication preferences before sending a reminder. The suggested follow-up windows are 2, 5 and 10 days after link creation, not scheduled messages.
      </div>

      <div className="relative">
        <Search className="absolute left-3 top-3.5 h-4 w-4 text-muted-foreground" aria-hidden="true" />
        <label htmlFor="followups-filter" className="sr-only">Find a quote or customer</label>
        <Input id="followups-filter" value={filter} onChange={(event) => setFilter(event.target.value)}
          placeholder="Search quotes or customers" className="min-h-11 pl-10" data-testid="input-followups-filter" />
      </div>

      {query.isLoading ? <p role="status" className="p-6 text-sm text-muted-foreground">Checking saved quotes…</p> :
        query.isError ? <div role="alert" className="rounded-lg border border-destructive/40 p-4 text-sm">
          Couldn&apos;t load the quote list. No follow-up suggestions are available.
          <Button variant="outline" className="ml-3" onClick={() => void query.refetch()}>Retry</Button>
        </div> : (
          <>
            <p className="text-sm text-muted-foreground" data-testid="followups-count">
              {shown.length} quote{shown.length === 1 ? "" : "s"} to review
            </p>
            {copyError && <p role="alert" className="rounded-md border border-destructive/40 px-3 py-2 text-sm">Couldn&apos;t copy the message. Check your browser&apos;s clipboard permission.</p>}
            {shown.length === 0 && <div className="rounded-lg border border-dashed border-border bg-card p-8 text-center">
              <ClipboardCheck className="mx-auto mb-3 h-9 w-9 text-muted-foreground" aria-hidden="true" />
              <p className="font-semibold">No follow-up suggestions right now</p>
              <p className="mt-2 text-sm text-muted-foreground">Only reviewed, unanswered and unexpired quotes with a recent link are considered.</p>
            </div>}
            <div className="grid gap-3 lg:grid-cols-2">
              {shown.map((item) => (
                <article key={item.quoteId} className="min-w-0 rounded-xl border border-border bg-card p-4" data-testid={`followup-quote-${item.quoteId}`}>
                  <div className="flex flex-wrap items-start justify-between gap-2">
                    <div className="min-w-0">
                      <h2 className="break-words font-semibold">{item.title}</h2>
                      <p className="mt-1 text-sm text-muted-foreground">{item.customerName || "Customer not named"} · Quote #{item.quoteId}</p>
                    </div>
                    <span className="inline-flex items-center gap-1 rounded-full bg-muted px-2.5 py-1 text-xs font-semibold">
                      <Clock3 className="h-3.5 w-3.5" aria-hidden="true" /> Day {item.daysSinceLinkCreated}
                    </span>
                  </div>
                  <p className="mt-3 text-sm font-medium">{item.headline}</p>
                  <p className="mt-2 text-xs text-muted-foreground">
                    {item.needsContactReview ? "Check and link this customer’s contact details before any reminder." :
                      "Linked contact available. Still confirm the saved address and whether the quote was actually delivered."}
                  </p>
                  <div className="mt-3 rounded-md bg-muted/50 p-3">
                    <p className="mb-2 text-xs font-semibold text-muted-foreground">Draft message to review</p>
                    <p className="whitespace-pre-wrap text-sm leading-relaxed">{item.suggestedMessage}</p>
                  </div>
                  <div className="mt-4 flex flex-wrap gap-2">
                    <Button type="button" variant="outline" className="min-h-11 gap-2"
                      onClick={() => void copySuggestion(item.quoteId, item.suggestedMessage)}
                      data-testid={`button-copy-followup-${item.quoteId}`}>
                      <Copy className="h-4 w-4" aria-hidden="true" />
                      {copied === item.quoteId ? "Copied" : "Copy draft"}
                    </Button>
                    <Link href={`/quotes?quoteId=${item.quoteId}`} className="inline-flex min-h-11 items-center gap-2 rounded-lg border border-border px-4 text-sm font-medium hover:bg-muted">
                      <Mail className="h-4 w-4" aria-hidden="true" /> Review quote
                    </Link>
                  </div>
                </article>
              ))}
            </div>
          </>
        )}
    </main>
  );
}
