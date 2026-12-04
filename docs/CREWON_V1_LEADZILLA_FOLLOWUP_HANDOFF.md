# CREWON V1 — LeadZilla benchmark: Quote Follow-up Queue

**4 December 2026 | Actual GitHub code committed, NOT Replit-integrated/tested/published**

## Source and product fit

Reviewed LeadZilla's current public pages:

- https://leadzilla.co.uk — trade-led marketing/customer lifecycle, missed calls answered, quote chasing, review requests
- https://leadzilla.co.uk/how-it-works/ — detailed stages: enquiry, AI reception/inbox, quote follow-up day 2/day 5, appointment reminders, on-my-way notifications, payment links, reviews and service reminders
- https://leadzilla.co.uk/servicem8/ — synchronise job status to stop chasers and trigger reviews, without making the tradesperson maintain two job records
- https://leadzilla.co.uk/free-setup/ — guided business setup, email and domain verification, connected calendar/social, training and support

CREWON differentiator: trade-first job → quote → acceptance → scheduled work → invoice/accounting/certification in **one platform**, with marketing automation driven by the same authoritative customer/job data.

## Implemented in this PR

1. New pure `quoteFollowUpSuggestions` engine, no writes, network calls, secrets or background tasks.
2. Candidate rule: quote must be `reviewed`, have a `sharedAt` timestamp, have **no** `respondedAt`, and not be expired. Ignore drafts, accepted, rejected, change-requested, bad timestamps and future share dates.
3. Proposed windows: day 2–4 gentle receipt check, day 5–9 ask about questions, day 10–14 final manual check, then stop. They are **recommendations**, not scheduled sends.
4. Contact safety: preserve `contactId` as the only authoritative contact link; require owner review for unlinked quotes/missing email. Never match recipients by display name.
5. New responsive `/follow-ups` page and sidebar entry. Search, reason/status, draft preview and **Copy draft** button; review the actual quote in the existing quote builder. It deliberately does not create a new quote token, email/SMS anyone, mark sent, or claim delivery.
6. Tests for candidate windows and excluded response states, expiry/contact safety, and a synthetic browser viewport showing zero write requests.

## Important qualifications

`sharedAt` currently means the secure link was created. It **does not prove email delivery**. The UI states that explicitly. The owner must check that the customer actually received the quote, the quote has not been revised, and sending would be appropriate.

A copyable draft is **not an active reminder or an email integration**. Do not describe it as automated follow-up until an actual delivery pipeline has been implemented and verified with opt-in/permissions, provider status, idempotent sends, retries and opt-outs.

For UK email/SMS marketing, review the ICO's PECR guidance on consent and the conditional soft opt-in: https://ico.org.uk/for-organisations/direct-marketing-and-privacy-and-electronic-communications/guidance-on-direct-marketing-using-electronic-mail/how-do-we-comply-with-the-pecr-electronic-mail-marketing-rules/ . Do **not** assume having a customer's phone/email or a requested quote authorises unrelated promotions. Separate service messages from marketing messages and retain any required opt-out evidence.

## Replit integration/verification order

1. **Do not interrupt Task #77**, which is marked active/waiting for input and owns customer, quote and document-send workflows. Reconcile its changes and ensure actual send actions and account email config are reliable first. GitHub draft PR #15 global quick actions remains separate.
2. Compare the latest Replit source to this PR. If a newer equivalent follow-up queue exists, preserve that implementation and adopt only useful tests.
3. Cherry-pick/reconcile the narrow files: `artifacts/buildai/src/lib/quote-follow-up-suggestions.ts`, `artifacts/buildai/src/pages/follow-ups.tsx`, new `/follow-ups` route and sidebar link, `artifacts/buildai/tests/quote-followups.spec.ts`. Do not overwrite newer changes to App.tsx or sidebar.
4. Test typecheck, frontend build and Playwright synthetic tests at 390px and desktop. This first feature does **not** require database writes; all browser API traffic should be mocked.
5. Verify real auth behaviour and business isolation independently; this PR intentionally **does not** change the shared-password pilot guard or private quote API.
6. Keep changes in development preview; no production merge/publish or real customer emails without explicit approval.

## Future milestones (NOT claimed implemented here)

**Milestone B — communications that actually work:** verified sender/domain and webhooks; reviewed quote and invoice sending with PDFs, link statuses, owner alerts on accept/decline/request changes, retry-safe delivery event logs. Replit previously reported missing Resend credentials.

**Milestone C — actual automation:** background scheduler with consent/opt-out checks, per-company templates and time zone/quiet hours; deduplication keys per quote revision and stage; cancellation on accepted/declined/changes-requested/expired/unsubscribed; preview/sandbox mode, audit trail and explicit owner enablement. Missed-call SMS text-back only after verified Twilio integration, phone ownership and compliant customer communications.

**Milestone D — trades lifecycle:** booking confirmation/reminders and on-my-way messages, review requests on completed jobs (drafts already exist in CREWON), source/UTM attribution, campaign ROI, and a unified customer communication timeline.

**Milestone E — payments and paid plans:** customer deposit/invoice checkout is separate from CREWON SaaS subscription Stripe and must not be represented as functional without live payment integration.

A launch requires verified single/multi-company identity isolation, end-to-end quote/job/invoice flow, tested email replies and documents, and synthetic staging previews.
