/** Build one customer-facing context for both downloaded and emailed invoices. */
export function invoiceDocumentContext(
  invoice: { clientName?: string | null },
  contact?: { name?: string | null; address?: string | null } | null,
  job?: { id: number; title: string; address?: string | null } | null,
  quoteWorkflow?: { customerName?: string; billingAddress?: string; siteAddress?: string } | null,
) {
  return {
    customerName: invoice.clientName || contact?.name || quoteWorkflow?.customerName,
    billingAddress: contact?.address || quoteWorkflow?.billingAddress,
    siteAddress: job?.address || quoteWorkflow?.siteAddress,
    jobReference: job ? `JOB-${String(job.id).padStart(4, "0")} · ${job.title}` : undefined,
  };
}
