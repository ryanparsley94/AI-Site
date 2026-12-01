import type { Contact, Job } from "@workspace/api-client-react";

export function getJobInvoicePrefill(job: Job, contact?: Contact | null) {
  const jobReference = `JOB-${String(job.id).padStart(4, "0")}`;
  return {
    jobId: job.id,
    clientName: contact?.name?.trim() || job.contactName,
    contactPhone: contact?.phone?.trim() || job.contactPhone,
    contactEmail: contact?.email?.trim() || "",
    jobReference,
    description: job.description?.trim() || job.title,
    notes: [
      `Direct invoice for ${jobReference} — ${job.title}`,
      job.address?.trim() ? `Work site: ${job.address.trim()}` : "",
    ].filter(Boolean).join("\n"),
  };
}
