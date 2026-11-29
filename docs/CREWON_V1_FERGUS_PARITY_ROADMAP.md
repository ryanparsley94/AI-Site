# CREWON V1 — Fergus feature-parity roadmap (29 Nov 2026)

Source: user's supplied Facebook comment about Fergus vs Tradify, checked against Fergus public feature/help pages. This is a **product requirement plan** for CREWON, not a claim that these features are implemented or commercially tested. Build native CREWON workflows; do not copy Fergus branding, graphics, design assets or proprietary code.

## The promise

CREWON must make it obvious what needs doing next: which jobs need booking, which quotes need approval, which jobs are ready to invoice and which balances are still unpaid. Each action should stay connected to one customer, site and job. AI may prepare or suggest work, but a user must approve prices, customer messages, schedules, invoices and payments.

## Baseline / current gaps

- **Job tracking:** Existing job statuses (pending confirmation, scheduled, in progress, completed, cancelled) and invoice statuses (draft, sent, paid) are not a connected workflow. This branch introduces a **read-only job-stage strip** on job edit sheets; it does not change job data or invent a paid balance. The underlying financial lifecycle and full job detail page remain follow-up work.
- **Scheduling:** Day/week/month schedule, engineer filtering and status colours exist. Drag/drop rescheduling, persistent per-engineer colour settings, reminder preferences, conflict handling and reliable verified Google Calendar two-way sync are incomplete.
- **Quote speed:** Quote document styling exists; reusable **scope/line-item templates and shared price book** do not. Build customer-independent templates containing description, quantities, default units, editable labour/material prices, markups, VAT treatment and exclusions. For the Parsley pilot, hourly rate £50 and normal material markups 15–20% are editable example settings, not global hardcoded defaults.
- **Deposits:** Customer acceptance, deposit calculation and balance display exist, but paying a deposit online is **not** built. Existing Stripe integration handles CREWON SaaS subscriptions, not customer job deposits. Keep payments strictly separated.
- **Accounting:** Xero OAuth and invoice export code exist but live connection, payment import/reconciliation, contact sync and idempotent retry tests are not established. QuickBooks remains desirable, but V1 should deliver one sound integration at a time.
- **AI office assistant:** Some schedule/invoice lookup logic exists. Add permission-filtered, read-only natural language queries first ("Which jobs need scheduling?", "Which completed jobs still need invoicing?", "Show overdue invoices", "What is booked for tomorrow?"). Only then allow suggested changes with human confirmation.
- **Security:** Shared admin session and incomplete company scoping remain release blockers. These features are NOT safe for multi-company SaaS or real production customer data yet.

## Priority order and acceptance criteria

### P0 — Job-stage visibility (first code slice in this branch)

Read-only linear progress strip on the existing job editor: Needs scheduling → Scheduled → In progress → Ready to invoice → Invoice issued → Paid. Use only existing supported statuses. A cancelled job is a separate terminal state.

**Important billing rule:** a deposit invoice marked paid must not cause the whole job to appear paid. Current invoices lack a reliable deposit/final category, so 'Paid' requires a trusted, separately verified final-balance reconciliation signal; the first UI integration never supplies this signal. Display a review note for completed jobs with invoices that could be deposits. The strip must never mutate database statuses.

Tests: pending/scheduled/in-progress/completed/draft/sent/paid/cancelled; early deposit payment never advances operational state; all-invoices-paid is insufficient without explicit verified-final flag. Verify accessibility on mobile, iPad and desktop.

### P1 — Fast quoting

Admin-managed, business-scoped **quote templates** (e.g., consumer unit replacement, EICR, EV charger, socket additions, downlights) and reusable line items/price books. Copy template into a new **draft**, preserving a frozen snapshot; later template edits must not change issued or accepted quotes. Search line items; insert, edit quantities/prices, calculate VAT and deposit correctly; pricing must require human review before sharing. No generated supplier prices claimed as live without supplier verification.

### P1 — Dispatch and visual calendar

Staff diary with colour-coded jobs/engineers; unscheduled queue; day/week/month and mobile views; move/assign via drag-and-drop and accessible alternatives; conflict warnings and audit history. Google Calendar sync must be opt-in and idempotent, with clear directionality and conflict handling. Automated customer/staff reminders require explicit approval and opt-in channel settings.

### P1 — Quote approval → job deposit checkout

After customer accepts a reviewed quote, offer a **secure hosted checkout** for the exact configured deposit only (e.g. Stripe Connect or another suitable provider with contractor settlement/KYC); do not store card details in CREWON. Webhooks must be signed, replay-safe and company/quote scoped. Show pending/paid/failed/refunded states, preserve total vs deposit vs remaining balance (deposit isn't an extra fee). No automatic recording of a paid deposit from a mere redirect. Handle 0% deposits; no charge should be attempted until the contractor has approved commercial terms.

### P1 — Xero bookkeeping

Authorised per-company OAuth; sync customer, invoices, credit notes and payments with idempotency and audit log. No duplicate documents on retry. Support disconnect/reconnect, expired tokens, refunds, reconciled deposits and accounting-ledger authority. End-to-end test with synthetic records and a proper sandbox; never use an actual Parsley account as a test fixture.

### P1 — AI office queries

Natural language answers must be computed from the **same authoritative job, quote, calendar and invoice records** as the UI; show clickable matching records and timestamps, no invented totals. Example queries:
- "Which jobs are completed but not invoiced?"
- "Which accepted quotes have not been booked in?"
- "What jobs are scheduled this week?"
- "Which deposits are outstanding?"
- "What invoices are overdue?"
Read-only initially. Role-based access, business isolation and human confirmation are mandatory before any AI action.

### P2 — Multi-operator readiness

User-specific logins, roles, audit trail, robust tenant isolation, offline-friendly engineer job card, timesheets, site notes and photos, certification, supplier integrations, payment reporting. Voice/AI receptionist integration is intentionally the **last V1 feature**. The lead marketplace stays V2.

## Delivery sequence and gates

1. Integrate and verify existing PR #9 (Tradify import), #11 (CRM safeguards and CSV exports), #12 (quotes/security/conversions) **before** this dependent branch. Replit's workspace may be newer; reconcile without overwriting it.
2. Review/integrate job progress component and read-only data mapping from this PR. Run unit/UI checks and typechecks. No schema change in this slice. Make sure 'Paid' never displays without verified final reconciliation.
3. Build quote templates, then calendar enhancements, hosted deposit checkout, Xero reconciliation and AI queries in separate scoped branches. Avoid asking Replit to develop all simultaneously.
4. Use a **positively verified disposable test database** for all write-capable tests, and prove browser/API test traffic is pinned to that database before starting. Never use a production DATABASE_URL for fixtures. Do not publish automatically or import real customer data.
5. Security launch gate: proper per-user tenant permissions, end-to-end two-company isolation, provider webhook validation, payment reconciliation and disaster recovery.

## Research links

- Fergus status and job lists: https://help.fergus.com/en/articles/12678932-job-list-view
- Job scheduling: https://fergus.com/uk/features/scheduling/
- Quote templates: https://help.fergus.com/en/articles/3689232-creating-quotes-and-estimates
- Deposits: https://help.fergus.com/en/articles/11381674-deposits-for-quotes-and-estimates
- Xero: https://help.fergus.com/en/articles/10593481-xero-integration
- AI office assistant: https://help.fergus.com/en/articles/16935791-what-is-ai-at-fergus
