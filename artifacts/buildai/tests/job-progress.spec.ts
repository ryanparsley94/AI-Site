import { test, expect } from "@playwright/test";
import { deriveJobProgress, JOB_PROGRESS_STAGES } from "../src/lib/job-progress";

test("job stage list stays ordered from scheduling to final payment", () => {
  expect(JOB_PROGRESS_STAGES.map(stage => stage.id)).toEqual([
    "needs_scheduling", "scheduled", "in_progress", "ready_to_invoice", "invoiced", "paid",
  ]);
});

test("new and pending jobs need scheduling", () => {
  expect(deriveJobProgress({ jobStatus: "pending_confirmation" }).current).toBe("needs_scheduling");
});

test("scheduled jobs stay scheduled even with a sent deposit invoice", () => {
  expect(deriveJobProgress({ jobStatus: "scheduled", invoiceStatuses: ["sent"] }).current).toBe("scheduled");
});

test("work in progress is not marked paid when a deposit has been paid", () => {
  expect(deriveJobProgress({ jobStatus: "in_progress", invoiceStatuses: ["paid"] }).current).toBe("in_progress");
});

test("completed work without invoice is ready to invoice", () => {
  expect(deriveJobProgress({ jobStatus: "completed" }).current).toBe("ready_to_invoice");
});

test("completed work with a draft invoice is still ready for invoice approval", () => {
  const stage = deriveJobProgress({ jobStatus: "completed", invoiceStatuses: ["draft"] });
  expect(stage.current).toBe("ready_to_invoice");
  expect(stage.notice).toContain("draft invoice");
});

test("issued invoice prompts balance review rather than automatic paid status", () => {
  const stage = deriveJobProgress({ jobStatus: "completed", invoiceStatuses: ["paid"] });
  expect(stage.current).toBe("invoiced");
  expect(stage.notice).toContain("deposit");
});

test("only explicit verified final-balance payment allows paid stage", () => {
  expect(deriveJobProgress({
    jobStatus: "completed", invoiceStatuses: ["paid"], finalBalanceConfirmedPaid: true,
  }).current).toBe("paid");
  expect(deriveJobProgress({
    jobStatus: "completed", invoiceStatuses: ["paid", "sent"], finalBalanceConfirmedPaid: true,
  }).current).toBe("invoiced");
});

test("cancelled jobs never show normal progression", () => {
  expect(deriveJobProgress({
    jobStatus: "cancelled", invoiceStatuses: ["paid"], finalBalanceConfirmedPaid: true,
  }).current).toBe("cancelled");
});
