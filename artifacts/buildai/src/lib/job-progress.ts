/**
 * Read-only job progress projection. It never mutates records.
 *
 * Important: current invoices do not distinguish deposit invoices from final
 * invoices. Do not infer "Paid" from a paid deposit, or mark the job fully
 * invoiced when only a deposit has been sent. Until the server has verified
 * final-balance reconciliation, finalBalanceConfirmedPaid must remain false.
 */
export const JOB_PROGRESS_STAGES = [
  { id: "needs_scheduling", label: "Needs scheduling" },
  { id: "scheduled", label: "Scheduled" },
  { id: "in_progress", label: "In progress" },
  { id: "ready_to_invoice", label: "Ready to invoice" },
  { id: "invoiced", label: "Invoice issued" },
  { id: "paid", label: "Paid" },
] as const;

export type JobProgressStage = typeof JOB_PROGRESS_STAGES[number]["id"];
export type JobProgressResult = {
  current: JobProgressStage | "cancelled";
  currentIndex: number;
  notice: string | null;
};

type JobProgressInput = {
  jobStatus: string;
  invoiceStatuses?: readonly string[];
  /** Only set from a verified final-balance reconciliation, never from a deposit. */
  finalBalanceConfirmedPaid?: boolean;
};

export function deriveJobProgress({
  jobStatus,
  invoiceStatuses = [],
  finalBalanceConfirmedPaid = false,
}: JobProgressInput): JobProgressResult {
  if (jobStatus === "cancelled") {
    return { current: "cancelled", currentIndex: -1, notice: null };
  }
  const at = (current: JobProgressStage, notice: string | null = null): JobProgressResult => ({
    current, currentIndex: JOB_PROGRESS_STAGES.findIndex(stage => stage.id === current), notice,
  });

  // Deposit invoices can be issued or paid before work has even started.
  // Neither one advances the operational progress strip.
  if (jobStatus === "pending_confirmation") return at("needs_scheduling");
  if (jobStatus === "scheduled") return at("scheduled");
  if (jobStatus === "in_progress") return at("in_progress");
  if (jobStatus !== "completed") return at("needs_scheduling");

  const validStatuses = invoiceStatuses.filter(status => ["draft", "sent", "paid"].includes(status));
  if (validStatuses.length === 0) return at("ready_to_invoice");
  if (validStatuses.every(status => status === "draft")) {
    return at("ready_to_invoice", "A draft invoice exists. Review and approve it before sending.");
  }

  // Reaching the final Paid stage requires a separate verified reconciliation
  // signal, in addition to the existing invoices being paid.
  if (finalBalanceConfirmedPaid && validStatuses.every(status => status === "paid")) {
    return at("paid");
  }

  return at(
    "invoiced",
    "An invoice is recorded. Check whether it covers the final balance; a deposit invoice or payment is not proof that the whole job is paid.",
  );
}
