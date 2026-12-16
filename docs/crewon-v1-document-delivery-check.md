# V1 release check: quote and invoice PDFs + email

Use the existing private CrewON preview only. Record the exact Git revision. Use a disposable database, two fictional companies, and a test inbox or mail capture service. Block all other recipients in staging; no real customer records, paid sends, or production publish. Do not call an AI provider that would incur a charge.

## 1. Quote
- From a dummy job, generate an AI draft, edit the title and a line, save, then reopen. Verify the edited values persist, customer and site match the job, and totals follow the configured pricing/VAT. Record separately if generation is mocked or unavailable.
- Generate and download the quote PDF on a phone-width viewport. Open the file and compare customer, site, reference, scope, line prices, tax and total with the saved quote. Internal materials cost and margin must not appear.
- Choose Send, review the recipient, subject and exact attachment, then explicitly confirm. Inspect the message in the test inbox and open the attached PDF; provider acceptance alone is not receipt. Verify the history shows the actual outcome.

## 2. Invoice
- From the accepted test quote/job, create the invoice and confirm correct customer, site, amounts and reference. Repeat to make sure an accidental retry cannot create a duplicate invoice.
- Generate and open the invoice PDF. Review and send it to the test inbox, and confirm the attachment matches the invoice saved in CrewON. Check that quote and invoice statuses remain separate.
- In a separate contractor fixture, reconcile actual direct materials, CIS basis and reverse-charge VAT against the approved QuickBooks example before moving contractor invoices. Keep existing billing in place until then.

## 3. Failure and separation
- With email unconfigured, saving and downloading still work; sending shows what needs setup, never a fake “sent”.
- Simulate a send failure. Keep the existing document and allow a safe retry. Check a rapid double tap does not send duplicate messages. Preserve a clear display of queued, accepted, delivered (only with evidence), and failed where supported.
- From the second fictional company, confirm the first company's document cannot be viewed, downloaded or sent.
- Record pass/fail/not run, exact error, and evidence for each step. This checklist is not evidence the feature works.

## Existing work to reconcile
Quote editor PR #22, quote/job/invoice PR #12 and fixture #14, email setup PR #21, invoice migration PR #25, shared mobile foundation PR #26, and existing V1 issue #24. Do not duplicate changes. Prove the quote first, then close the gaps in PDF and email delivery.