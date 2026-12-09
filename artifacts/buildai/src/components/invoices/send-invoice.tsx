import { useState } from "react";
import { useQueryClient } from "@tanstack/react-query";
import {
  getGetJobQueryKey,
  getGetInvoiceQueryKey,
  getGetContactQueryKey,
  getGetQuoteQueryKey,
  getListDocumentDeliveryAttemptsQueryKey,
  getListInvoicesQueryKey,
  useGetCompany,
  useGetContact,
  useGetEmailSettings,
  useGetJob,
  useGetQuote,
  useListDocumentDeliveryAttempts,
  useSendInvoice,
  type Invoice,
} from "@workspace/api-client-react";
import { AlertTriangle, FileText, Send } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Textarea } from "@/components/ui/textarea";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { useToast } from "@/hooks/use-toast";
import { downloadInvoicePDF } from "@/lib/invoice-pdf";
import { openPdfPreview, pdfBytesToBase64 } from "@/lib/email-pdf";
import { formatCurrency } from "@/lib/utils";

const statusLabel: Record<string, string> = {
  queued: "Queued",
  sending: "Sending",
  accepted: "Accepted by email provider — delivery not confirmed",
  delivered: "Delivered",
  failed: "Failed",
  unknown: "Unknown — check the provider before retrying",
};

export function SendInvoiceDialog({ invoice }: { invoice: Invoice }) {
  const [open, setOpen] = useState(false);
  const [pdf, setPdf] = useState<Uint8Array | null>(null);
  const [pdfName, setPdfName] = useState("");
  const [recipient, setRecipient] = useState("");
  const [subject, setSubject] = useState("");
  const [message, setMessage] = useState("");
  const [preparing, setPreparing] = useState(false);
  const queryClient = useQueryClient();
  const { toast } = useToast();
  const quoteQuery = useGetQuote(invoice.quoteId ?? 0, {
    query: { queryKey: getGetQuoteQueryKey(invoice.quoteId ?? 0), enabled: Boolean(invoice.quoteId) },
  });
  const jobId = invoice.jobId ?? quoteQuery.data?.jobId ?? 0;
  const jobQuery = useGetJob(jobId, { query: { queryKey: getGetJobQueryKey(jobId), enabled: Boolean(jobId) } });
  const contactId = invoice.contactId ?? jobQuery.data?.contactId ?? quoteQuery.data?.contactId ?? 0;
  const contactQuery = useGetContact(contactId, {
    query: { queryKey: getGetContactQueryKey(contactId), enabled: Boolean(contactId) },
  });
  const companyQuery = useGetCompany();
  const emailSettings = useGetEmailSettings();
  const sendInvoice = useSendInvoice();
  const attemptsQuery = useListDocumentDeliveryAttempts(
    { deliveryType: "invoice", recordId: invoice.id },
    { query: { queryKey: getListDocumentDeliveryAttemptsQueryKey({ deliveryType: "invoice", recordId: invoice.id }), enabled: open } },
  );
  const contact = contactQuery.data;
  const readiness = emailSettings.data;
  const latestAttempt = attemptsQuery.data?.[attemptsQuery.data.length - 1];
  const blockedByUnresolvedAttempt = attemptsQuery.data?.some(a => ["queued", "sending", "accepted", "delivered", "unknown"].includes(a.status)) ?? false;

  const openDialog = () => {
    setPdf(null);
    setPdfName("");
    setRecipient(contact?.email ?? "");
    setSubject(`Invoice ${invoice.invoiceNumber}`);
    setMessage(`Hello ${contact?.name ?? invoice.clientName ?? "there"},\n\nPlease find attached invoice ${invoice.invoiceNumber}${jobQuery.data ? ` for ${jobQuery.data.title}` : ""}.\nPayment due: ${invoice.dueDate}\nTotal due: ${formatCurrency(invoice.total)}\n\nThank you for your business.`);
    setOpen(true);
  };

  const preparePdf = async () => {
    if (!companyQuery.data || !contact?.email || invoice.status !== "draft") return;
    setPreparing(true);
    try {
      const filename = `invoice-${invoice.invoiceNumber.replace(/\s+/g, "-").toLowerCase()}.pdf`;
      const bytes = await downloadInvoicePDF(invoice, companyQuery.data, {
        customerName: contact.name,
        billingAddress: contact.address,
        siteAddress: jobQuery.data?.address,
        jobReference: jobQuery.data ? `JOB-${String(jobQuery.data.id).padStart(4, "0")} · ${jobQuery.data.title}` : undefined,
      }, false);
      setPdf(bytes);
      setPdfName(filename);
      setRecipient(contact.email);
    } catch {
      toast({ title: "Could not prepare the invoice PDF", description: "No email was sent. Check the invoice and try again.", variant: "destructive" });
    } finally {
      setPreparing(false);
    }
  };

  const submit = () => {
    if (!pdf || !contact?.email) return;
    sendInvoice.mutate({
      id: invoice.id,
      data: {
        idempotencyKey: crypto.randomUUID().replaceAll("-", ""),
        recipient,
        subject,
        message,
        attachmentName: pdfName,
        attachmentBase64: pdfBytesToBase64(pdf),
      },
    }, {
      onSuccess: attempt => {
        queryClient.invalidateQueries({ queryKey: getListInvoicesQueryKey() });
        queryClient.invalidateQueries({ queryKey: getGetInvoiceQueryKey(invoice.id) });
        queryClient.invalidateQueries({ queryKey: getListDocumentDeliveryAttemptsQueryKey({ deliveryType: "invoice", recordId: invoice.id }) });
        if (attempt.status === "accepted") toast({ title: "Email accepted by provider", description: "Delivery is not confirmed yet." });
        else if (attempt.status === "unknown") toast({ title: "Email result is unknown", description: "Check the email provider before trying again.", variant: "destructive" });
        else toast({ title: "Email was not accepted", description: attempt.error ?? "Check the email setup and retry.", variant: "destructive" });
      },
      onError: (error: unknown) => {
        const detail = (error as { response?: { data?: { error?: string } } }).response?.data?.error;
        toast({ title: "Invoice was not sent", description: detail ?? "No delivery was confirmed. Check the invoice and email setup.", variant: "destructive" });
        void attemptsQuery.refetch();
      },
    });
  };

  const missing = readiness?.missingSettings ?? ["RESEND_API_KEY", "RESEND_FROM_EMAIL"];
  const canPrepare = Boolean(readiness?.resendConfigured && companyQuery.data && contact?.email && invoice.status === "draft" && !blockedByUnresolvedAttempt);

  return (
    <>
      <Button type="button" className="min-h-11 gap-2" onClick={openDialog} disabled={invoice.status !== "draft"} data-testid={`button-send-invoice-${invoice.id}`}>
        <Send size={15} />Send invoice
      </Button>
      <Dialog open={open} onOpenChange={setOpen}>
        <DialogContent className="max-h-[90vh] overflow-y-auto sm:max-w-xl">
          <DialogHeader>
            <DialogTitle>Review invoice email</DialogTitle>
            <DialogDescription>Confirm the linked customer, editable message and invoice PDF before sending. Sending does not create or collect a payment.</DialogDescription>
          </DialogHeader>
          {!readiness?.resendConfigured && <div className="rounded-lg border border-amber-500/30 bg-amber-500/10 p-3 text-sm" role="status" data-testid="invoice-email-not-configured">
            <p className="font-semibold">Email is not configured</p>
            <p className="mt-1 text-muted-foreground">In Replit Secrets, add {missing.map((name, index) => <span key={name}><code>{name}</code>{index < missing.length - 1 ? " and " : ""}</span>)}. Verify the sender domain in Resend before sending.</p>
          </div>}
          {readiness?.resendConfigured && !readiness.webhookConfigured && <p className="rounded-lg border border-amber-500/30 bg-amber-500/10 p-3 text-sm" role="status">Sending is available, but delivery receipts need <code>RESEND_WEBHOOK_SECRET</code> and a configured Resend delivery webhook.</p>}
          {!contactId && <p className="rounded-lg border border-destructive/30 bg-destructive/10 p-3 text-sm">This invoice has no linked customer contact. Link it to the correct job/customer before sending; CREWON will not guess from the name.</p>}
          {contactId > 0 && !contact?.email && <p className="rounded-lg border border-destructive/30 bg-destructive/10 p-3 text-sm">No email is recorded on the linked customer. Add a verified contact email first.</p>}
          {blockedByUnresolvedAttempt && <p className="rounded-lg border border-amber-500/30 bg-amber-500/10 p-3 text-sm">A previous invoice email is queued, accepted, delivered, or uncertain. Check its status before sending again.</p>}
          <div className="space-y-3">
            <label className="block space-y-1.5 text-sm"><span className="font-medium">To · linked customer</span><Input type="email" value={recipient} readOnly className="min-h-11" /></label>
            {pdf ? <>
              <label className="block space-y-1.5 text-sm"><span className="font-medium">Subject</span><Input value={subject} onChange={e => setSubject(e.target.value)} maxLength={200} className="min-h-11" /></label>
              <label className="block space-y-1.5 text-sm"><span className="font-medium">Message</span><Textarea value={message} onChange={e => setMessage(e.target.value)} rows={6} /></label>
              <div className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-border p-3 text-sm"><span className="flex items-center gap-2"><FileText size={16} className="text-primary" />{pdfName} · PDF attached</span><Button type="button" size="sm" variant="outline" onClick={() => openPdfPreview(pdf)}>Preview PDF</Button></div>
            </> : <p className="text-sm text-muted-foreground">Prepare a PDF from this invoice and its linked customer/job details. No email is sent during preparation.</p>}
            {latestAttempt && <p className="rounded-lg border border-border p-3 text-sm" data-testid="invoice-delivery-status"><span className="font-medium">Latest email:</span> {statusLabel[latestAttempt.status] ?? latestAttempt.status}{latestAttempt.error ? ` · ${latestAttempt.error}` : ""}</p>}
          </div>
          <DialogFooter className="gap-2">
            {pdf ? <Button type="button" className="min-h-11" onClick={submit} disabled={sendInvoice.isPending || !recipient || !subject.trim() || !message.trim() || blockedByUnresolvedAttempt} data-testid="button-confirm-send-invoice"><Send className="mr-2 h-4 w-4" />{sendInvoice.isPending ? "Submitting…" : latestAttempt?.status === "failed" ? "Retry email" : "Confirm and send"}</Button>
              : <Button type="button" className="min-h-11" onClick={() => void preparePdf()} disabled={!canPrepare || preparing} data-testid="button-prepare-send-invoice"><AlertTriangle className="mr-2 h-4 w-4" />{preparing ? "Preparing…" : "Prepare email review"}</Button>}
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </>
  );
}
