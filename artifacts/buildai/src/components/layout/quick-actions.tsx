import { useEffect, useMemo, useState } from "react";
import { Link, useLocation } from "wouter";
import {
  BriefcaseBusiness, CalendarDays, ClipboardList, FileText,
  Mail, Plus, ReceiptText, Search, Users,
} from "lucide-react";
import {
  Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle,
} from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";

/**
 * Navigation-only launcher. It never creates records or sends documents.
 * The destination retains ownership of customer/job selection and validation.
 */
const actions = [
  { title: "New job", hint: "Start a job and choose the customer", search: "add schedule booking work", href: "/jobs?create=1", icon: BriefcaseBusiness },
  { title: "Customers", hint: "Find a customer or add a new one", search: "contact client phone address create", href: "/contacts", icon: Users },
  { title: "Quotes", hint: "Open the quote builder and select New quote", search: "estimate quotation create pricing", href: "/quotes", icon: FileText },
  { title: "Invoices", hint: "Open invoices and select New invoice", search: "bill invoice create payment", href: "/invoices", icon: ReceiptText },
  { title: "Schedule", hint: "See this week's jobs and bookings", search: "calendar diary engineer", href: "/schedule", icon: CalendarDays },
  { title: "Tasks", hint: "See jobs and paperwork needing action", search: "to do outstanding overdue", href: "/tasks", icon: ClipboardList },
  { title: "Email inbox", hint: "Review customer messages", search: "messages mail replies", href: "/email-inbox", icon: Mail },
] as const;

export function QuickActions({
  open,
  onOpenChange,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
}) {
  const [search, setSearch] = useState("");
  const [location] = useLocation();

  // Keep the panel closed when another navigation path becomes active.
  useEffect(() => {
    onOpenChange(false);
    // The callback is owned by AppLayout and only route changes should close.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [location]);

  useEffect(() => {
    const onKeyDown = (event: KeyboardEvent) => {
      if ((event.metaKey || event.ctrlKey) && event.key.toLowerCase() === "k") {
        event.preventDefault();
        onOpenChange(!open);
      }
    };
    document.addEventListener("keydown", onKeyDown);
    return () => document.removeEventListener("keydown", onKeyDown);
  }, [open, onOpenChange]);

  useEffect(() => {
    if (!open) setSearch("");
  }, [open]);

  const visible = useMemo(() => {
    const q = search.trim().toLowerCase();
    if (!q) return actions;
    return actions.filter((action) =>
      `${action.title} ${action.hint} ${action.search}`.toLowerCase().includes(q),
    );
  }, [search]);

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="max-h-[min(88dvh,740px)] w-[calc(100vw-24px)] max-w-lg overflow-y-auto rounded-xl p-4 sm:p-6" data-testid="quick-actions-dialog">
        <DialogHeader>
          <DialogTitle className="flex items-center gap-2 text-xl"><Plus className="h-5 w-5 text-primary" aria-hidden="true" /> Quick actions</DialogTitle>
          <DialogDescription>
            Go straight to a customer, job or document. CREWON will not create or send anything until you confirm it on the destination screen.
          </DialogDescription>
        </DialogHeader>
        <label htmlFor="quick-actions-search" className="sr-only">Find a page or action</label>
        <div className="relative mt-2">
          <Search className="pointer-events-none absolute left-3 top-3.5 h-4 w-4 text-muted-foreground" aria-hidden="true" />
          <Input
            id="quick-actions-search"
            autoFocus
            autoComplete="off"
            className="h-11 pl-10"
            placeholder="Search jobs, customers, quotes…"
            value={search}
            onChange={(event) => setSearch(event.target.value)}
            data-testid="quick-actions-search"
          />
        </div>
        <nav aria-label="Quick actions" className="grid gap-2 sm:grid-cols-2">
          {visible.map(({ title, hint, href, icon: Icon }) => (
            <Link
              key={title}
              href={href}
              onClick={() => onOpenChange(false)}
              data-testid={`quick-action-${title.toLowerCase().replaceAll(" ", "-")}`}
              className="flex min-h-20 items-start gap-3 rounded-lg border border-border bg-card px-3 py-3 text-left transition-colors hover:border-primary/60 hover:bg-muted/40 focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-primary"
            >
              <span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-lg bg-primary/10 text-primary">
                <Icon className="h-5 w-5" aria-hidden="true" />
              </span>
              <span className="min-w-0">
                <strong className="block text-sm text-foreground">{title}</strong>
                <span className="mt-0.5 block text-xs leading-relaxed text-muted-foreground">{hint}</span>
              </span>
            </Link>
          ))}
          {visible.length === 0 && (
            <p className="col-span-full py-8 text-center text-sm text-muted-foreground" role="status">
              No matching page. Try “job”, “invoice” or “customer”.
            </p>
          )}
        </nav>
        <p className="hidden text-xs text-muted-foreground sm:block">Tip: press Ctrl+K (Windows) or ⌘K (Mac) to open this menu anywhere in CREWON.</p>
      </DialogContent>
    </Dialog>
  );
}
