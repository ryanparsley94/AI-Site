import {
  getGetContactQueryKey, getGetJobQueryKey, getGetQuoteQueryKey,
  useGetContact, useGetJob, useGetQuote, type Invoice,
} from "@workspace/api-client-react";
import { invoiceDocumentContext } from "./invoice-document-context";

/** Resolve only links on the saved invoice, never search by a customer name. */
export function useInvoiceDocumentContext(invoice?: Invoice) {
  const quoteId = invoice?.quoteId ?? 0;
  const quoteQuery = useGetQuote(quoteId, {
    query: { queryKey: getGetQuoteQueryKey(quoteId), enabled: Boolean(quoteId) },
  });
  const quote = quoteQuery.data;
  const jobId = invoice?.jobId ?? quote?.jobId ?? 0;
  const jobQuery = useGetJob(jobId, {
    query: { queryKey: getGetJobQueryKey(jobId), enabled: Boolean(jobId) },
  });
  const job = jobQuery.data;
  const contactId = invoice?.contactId ?? job?.contactId ?? quote?.contactId ?? 0;
  const contactQuery = useGetContact(contactId, {
    query: { queryKey: getGetContactQueryKey(contactId), enabled: Boolean(contactId) },
  });
  const contact = contactQuery.data;
  const loading = Boolean(
    (quoteId && quoteQuery.isLoading) || (jobId && jobQuery.isLoading) || (contactId && contactQuery.isLoading),
  );
  const error = Boolean(
    (quoteId && (quoteQuery.isError || (!quoteQuery.isLoading && quote?.id !== quoteId))) ||
    (jobId && (jobQuery.isError || (!jobQuery.isLoading && job?.id !== jobId))) ||
    (contactId && (contactQuery.isError || (!contactQuery.isLoading && contact?.id !== contactId))),
  );
  const context = invoiceDocumentContext(
    invoice ?? {}, contact, job,
    quote?.workflow as { customerName?: string; billingAddress?: string; siteAddress?: string } | undefined,
  );
  return { quote, job, contact, contactId, context, loading, error };
}
