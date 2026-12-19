import { useState } from "react";
import { useQueryClient } from "@tanstack/react-query";
import {
  getGetContactQueryKey,
  getGetJobQueryKey,
  getListDocumentDeliveryAttemptsQueryKey,
  getListQuotesQueryKey,
  useCreateQuoteAcceptanceLink,
  useGetContact,
  useGetCompany,
  useGetEmailSettings,
  useGetJob,
  useListDocumentDeliveryAttempts,
  useSendQuote,
  type Quote,
} from "@workspace/api-client-react";
import { calculateQuote, type QuoteWorkflow } from "@workspace/api-zod";
import { AlertTriangle, FileText, Send } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Textarea } from "@/components/ui/textarea";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { useToast } from "@/hooks/use-toast";
import { apiBase, normalizeWorkflow } from "@/components/quotes/helpers";
import { downloadQuotePdf } from "@/components/quotes/pdf";
import { openPdfPreview, pdfBytesToBase64 } from "@/lib/email-pdf";

const attemptLabel: Record<string, string> = {
  queued: "Queued",
  sending: "Sending",
  accepted: "Accepted by email provider — delivery not confirmed",
  delivered: "Delivered",
  failed: "Failed",
  unknown: "Unknown — check the provider before retrying",
};

export function SendQuoteDialog({ quote, onLinkCreated }: { quote: Quote; onLinkCreated?: (revision: number) => void }) {
  const [open, setOpen] = useState(false);
  const [url, setUrl] = useState("");
  const [revision, setRevision] = useState<number | null>(null);
  const [pdf, setPdf] = useState<Uint8Array | null>(null);
  const [pdfName, setPdfName] = useState("");
  const [recipient, setRecipient] = useState("");
  const [subject, setSubject] = useState("");
  const [message, setMessage] = useState("");
  const [preparing, setPreparing] = useState(false);
  const qc = useQueryClient();
  const { toast } = useToast();
  const jobId = quote.jobId ?? 0;
  const jobQuery = useGetJob(jobId, { query: { queryKey: getGetJobQueryKey(jobId), enabled: Boolean(quote.jobId) } });
  const contactId = quote.contactId ?? jobQuery.data?.contactId ?? 0;
  const contactQuery = useGetContact(contactId, { query: { queryKey: getGetContactQueryKey(contactId), enabled: Boolean(contactId) } });
  const companyQuery = useGetCompany();
  const emailSettings = useGetEmailSettings();
  const createLink = useCreateQuoteAcceptanceLink();
  const sendQuote = useSendQuote();
  const attemptsQuery = useListDocumentDeliveryAttempts(
    { deliveryType: "quote", recordId: quote.id },
    { query: { queryKey: getListDocumentDeliveryAttemptsQueryKey({ deliveryType: "quote", recordId: quote.id }), enabled: open } },
  );
  const contact = contactQuery.data;
  const readiness = emailSettings.data;
  const latestAttempt = attemptsQuery.data?.[attemptsQuery.data.length - 1];
  const blockedByUnresolvedAttempt = attemptsQuery.data?.some(a => ["queued", "sending", "accepted", "delivered", "unknown"].includes(a.status)) ?? false;

  const openDialog = () => {
    setUrl("");
    setRevision(null);
    setPdf(null);
    setPdfName("");
    setRecipient(contact?.email ?? "");
    setSubject(`Quote Q-${quote.id}: ${quote.title}`);
    setMessage(`Hello ${contact?.name ?? quote.workflow?.customerName ?? "there"},\n\nPlease review the attached quote. You can accept, decline, or request changes using the secure link below.`);
    setOpen(true);
  };

  const prepare = () => {
    if (!contact?.email || !quote.workflow || !companyQuery.data) return;
    setPreparing(true);
    createLink.mutate({ id: quote.id }, {
      onSuccess: async result => {
        try {
          // The link endpoint returns the current stored revision. Never attach
          // a previous revision's locally held PDF to a newer acceptance link.
          if (typeof quote.revision !== "number" || result.revision !== quote.revision + 1) {
            qc.invalidateQueries({ queryKey: getListQuotesQueryKey() });
            toast({ title: "Quote changed", description: "Close and reopen the saved quote before preparing its PDF.", variant: "destructive" });
            return;
          }
          onLinkCreated?.(result.revision);
          const responseUrl = `${window.location.origin}${apiBase()}${result.path}`;
          const workflow = normalizeWorkflow(quote.workflow as unknown as QuoteWorkflow);
          const bytes = await downloadQuotePdf({
            id: quote.id,
            title: quote.title,
            createdAt: quote.createdAt,
            workflow,
            calc: calculateQuote(workflow),
            company: companyQuery.data,
            draft: false,
            responseUrl,
            download: false,
          });
          const name = `quote-Q-${quote.id}.pdf`;
          setUrl(responseUrl);
          setRevision(result.revision);
          setPdf(bytes);
          setPdfName(name);
          setRecipient(contact.email!);
          setMessage(`Hello ${contact.name},\n\nPlease review the attached quote. You can accept, decline, or request changes using this secure link:\n${responseUrl}\n\nThe attached PDF contains the same response link.`);
          qc.invalidateQueries({ queryKey: getListQuotesQueryKey() });
        } catch {
          toast({ title: "Could not prepare the quote PDF", description: "No email was sent. Check the quote and try again.", variant: "destructive" });
        } finally {
          setPreparing(false);
        }
      },
      onError: () => {
        setPreparing(false);
        toast({ title: "Could not prepare the secure link", description: "No email was sent. The quote must still be reviewed and valid.", variant: "destructive" });
      },
    });
  };

  const submit = () => {
    if (!pdf || !revision || !url) return;
    sendQuote.mutate({
      id: quote.id,
      data: {
        idempotencyKey: crypto.randomUUID().replaceAll("-", ""),
        recipient,
        subject,
        message,
        attachmentName: pdfName,
        attachmentBase64: pdfBytesToBase64(pdf),
        revision,
        acceptanceUrl: url,
      },
    }, {
      onSuccess: attempt => {
        qc.invalidateQueries({ queryKey: getListDocumentDeliveryAttemptsQueryKey({ deliveryType: "quote", recordId: quote.id }) });
        qc.invalidateQueries({ queryKey: getListQuotesQueryKey() });
        if (attempt.status === "accepted") {
          toast({ title: "Email accepted by provider", description: "Delivery is not confirmed yet." });
        } else if (attempt.status === "unknown") {
          toast({ title: "Email result is unknown", description: "Check the email provider before trying again.", variant: "destructive" });
        } else {
          toast({ title: "Email was not accepted", description: attempt.error ?? "Check the email setup and retry.", variant: "destructive" });
        }
      },
      onError: (error: unknown) => {
        const detail = (error as { data?: { error?: string }; response?: { data?: { error?: string } } }).data?.error ?? (error as { response?: { data?: { error?: string } } }).response?.data?.error;
        toast({ title: "Quote was not sent", description: detail ?? "No delivery was confirmed. Check the quote and email setup.", variant: "destructive" });
        void attemptsQuery.refetch();
      },
    });
  };

  const missingSettings = readiness?.missingSettings ?? ["RESEND_API_KEY", "RESEND_FROM_EMAIL"];
  const canPrepare = Boolean(readiness?.resendConfigured && contact?.email && quote.workflow && companyQuery.data && !blockedByUnresolvedAttempt);

  return (
    <>
      <Button type="button" variant="outline" className="min-h-11 gap-2" onClick={openDialog} data-testid={`button-send-quote-${quote.id}`}>
        <Send size={15} />Send quote
      </Button>
      <Dialog open={open} onOpenChange={setOpen}>
        <DialogContent className="max-h-[90vh] overflow-y-auto sm:max-w-xl">
          <DialogHeader>
            <DialogTitle>Review quote email</DialogTitle>
            <DialogDescription>Review the recipient, message and PDF before confirming. Preparing a new link revokes the previous link; it does not send an email.</DialogDescription>
          </DialogHeader>
          {!readiness?.resendConfigured && (
            <div className="rounded-lg border border-amber-500/30 bg-amber-500/10 p-3 text-sm" role="status" data-testid="quote-email-not-configured">
              <p className="font-semibold">Email is not configured</p>
              <p className="mt-1 text-muted-foreground">In Replit Secrets, add {missingSettings.map((name, index) => <span key={name}><code>{name}</code>{index < missingSettings.length - 1 ? " and " : ""}</span>)}. Verify the sender domain in Resend before sending.</p>
            </div>
          )}
          {readiness?.resendConfigured && !readiness.webhookConfigured && (
            <p className="rounded-lg border border-amber-500/30 bg-amber-500/10 p-3 text-sm" role="status">Sending is available, but delivery receipts need <code>RESEND_WEBHOOK_SECRET</code> and a configured Resend delivery webhook.</p>
          )}
          {!contact?.email && <p className="rounded-lg border border-destructive/30 bg-destructive/10 p-3 text-sm">No email is recorded on the linked customer. Add a verified contact email; this dialog will not guess one.</p>}
          {blockedByUnresolvedAttempt && <p className="rounded-lg border border-amber-500/30 bg-amber-500/10 p-3 text-sm">A previous quote email is queued, accepted, delivered, or uncertain. Check its status before sending again.</p>}
          <div className="space-y-3">
            <label className="block space-y-1.5 text-sm"><span className="font-medium">To · linked customer</span><Input type="email" value={recipient} readOnly className="min-h-11" /></label>
            {url ? (
              <>
                <label className="block space-y-1.5 text-sm"><span className="font-medium">Subject</span><Input value={subject} onChange={e => setSubject(e.target.value)} maxLength={200} className="min-h-11" /></label>
                <label className="block space-y-1.5 text-sm"><span className="font-medium">Message</span><Textarea value={message} onChange={e => setMessage(e.target.value)} rows={6} /></label>
                <div className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-border p-3 text-sm">
                  <span className="flex items-center gap-2"><FileText size={16} className="text-primary" />{pdfName} · PDF attached</span>
                  <Button type="button" size="sm" variant="outline" disabled={!pdf} onClick={() => pdf && openPdfPreview(pdf)}>Preview PDF</Button>
                </div>
                <p className="break-all text-xs text-muted-foreground">Secure response link: {url}</p>
              </>
            ) : (
              <p className="text-sm text-muted-foreground">The link and PDF will be prepared after you continue. No email is sent during preparation.</p>
            )}
            {latestAttempt && <p className="rounded-lg border border-border p-3 text-sm" data-testid="quote-delivery-status"><span className="font-medium">Latest email:</span> {attemptLabel[latestAttempt.status] ?? latestAttempt.status}{latestAttempt.error ? ` · ${latestAttempt.error}` : ""}</p>}
          </div>
          <DialogFooter className="gap-2">
            {url ? (
              <Button type="button" className="min-h-11" onClick={submit} disabled={sendQuote.isPending || !pdf || !recipient.trim() || !subject.trim() || !message.trim() || blockedByUnresolvedAttempt} data-testid="button-confirm-send-quote">
                <Send className="mr-2 h-4 w-4" />{sendQuote.isPending ? "Submitting…" : latestAttempt?.status === "failed" ? "Retry email" : "Confirm and send"}
              </Button>
            ) : (
              <Button type="button" className="min-h-11" onClick={prepare} disabled={!canPrepare || preparing || createLink.isPending} data-testid="button-prepare-send-quote">
                {preparing || createLink.isPending ? "Preparing…" : "Prepare email review"}
              </Button>
            )}
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </>
  );
}
