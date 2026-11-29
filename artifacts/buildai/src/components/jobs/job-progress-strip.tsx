import { Check } from "lucide-react";
import { deriveJobProgress, JOB_PROGRESS_STAGES } from "@/lib/job-progress";

export function JobProgressStrip({
  jobStatus,
  invoiceStatuses = [],
  finalBalanceConfirmedPaid = false,
}: {
  jobStatus: string;
  invoiceStatuses?: readonly string[];
  /** Reserve for a trusted, final-balance payment reconciliation result. */
  finalBalanceConfirmedPaid?: boolean;
}) {
  const progress = deriveJobProgress({ jobStatus, invoiceStatuses, finalBalanceConfirmedPaid });
  if (progress.current === "cancelled") {
    return <div role="status" className="rounded-lg border border-destructive/40 bg-destructive/5 p-3 text-sm">This job was cancelled.</div>;
  }

  return (
    <section aria-label="Job progress" data-testid="job-progress" className="space-y-2">
      <div className="overflow-x-auto pb-1">
        <ol className="flex min-w-[630px] gap-2" aria-label="Job workflow stages">
          {JOB_PROGRESS_STAGES.map((stage, index) => {
            const complete = index < progress.currentIndex;
            const current = index === progress.currentIndex;
            return (
              <li
                key={stage.id}
                aria-current={current ? "step" : undefined}
                className="min-w-0 flex-1"
                data-testid={`job-stage-${stage.id}`}
              >
                <div className={`flex h-1.5 w-full rounded-full ${complete || current ? "bg-primary" : "bg-border"}`} />
                <div className="mt-2 flex items-start gap-1.5">
                  <span aria-hidden="true" className={`flex h-5 w-5 shrink-0 items-center justify-center rounded-full border text-[10px] ${complete ? "border-primary bg-primary text-primary-foreground" : current ? "border-primary text-primary" : "border-border text-muted-foreground"}`}>
                    {complete ? <Check className="h-3 w-3" /> : index + 1}
                  </span>
                  <span className={`text-[11px] leading-5 ${current ? "font-semibold text-foreground" : "text-muted-foreground"}`}>{stage.label}</span>
                </div>
              </li>
            );
          })}
        </ol>
      </div>
      <p role="status" className="text-xs text-muted-foreground">
        Current stage: <strong className="text-foreground">{JOB_PROGRESS_STAGES[progress.currentIndex].label}</strong>
      </p>
      {progress.notice && <p className="text-xs text-amber-700 dark:text-amber-300">{progress.notice}</p>}
    </section>
  );
}
