# CREWON V1 validation — 3 December 2026

## Scope and checkout

Validation of the existing job document actions and quote acceptance workflow on
`review/crewon-isolated-v1-validation`, based on commit
`4659184b772050af79c7d48f56706bbaa1025604`.
No checkout, merge, PR reconciliation, publication, or real-customer import was performed.

## Database safety

A new local PostgreSQL 16 cluster was initialized in a fresh temporary directory.
It listened on loopback only, separately from the existing application database.
No project database connection variable was changed persistently.
Every write-capable database command was explicitly pinned to this local target.

Before schema setup, a read-only identity query returned:

| Identity | Verified value |
| --- | --- |
| Database | `crewon_disposable_test` |
| Role | `crewontest` |
| Server address | `127.0.0.1` |
| Port | `55439` |
| Superuser | false |

The existing fixture guard additionally checked explicit disposable-fixture opt-in
and refused production/deployment execution. The integration suite required the
company/contact/quote/job/invoice tables to be empty before fixture creation.
Schema setup used the normal **non-force** Drizzle push on this verified local target.
After the first successful suite, all five fixture table counts were zero.
The final strengthened suite also passed its preflight and cleanup; the final
company/contact/quote/job/invoice counts were again `0 | 0 | 0 | 0 | 0`.
The local database and isolated Vite test processes were stopped after validation.
This database was temporary test infrastructure, not a durable preview database.

## Final checks

| Check | Final result |
| --- | --- |
| API quote acceptance integration | **3 passed, 0 failed, 0 skipped** |
| Job document browser tests | **4 passed, 0 failed** |
| API TypeScript check | passed, exit 0 |
| Frontend TypeScript check | passed, exit 0 |
| API build | passed, exit 0 |
| Frontend build | passed, exit 0 |

Commands:

```sh
# API test command ran with a process-local connection to the verified local DB,
# fixture opt-in, matching test port, NODE_ENV=test, REPLIT_DEPLOYMENT=0.
pnpm --filter @workspace/api-server run test:quote-acceptance

CREWON_TEST_WEB_ORIGIN=http://127.0.0.1:5173 \
  PLAYWRIGHT_CHROMIUM_EXECUTABLE_PATH="$(command -v chromium)" \
  pnpm --filter @workspace/buildai exec playwright test \
  tests/job-create-documents.spec.ts --reporter=list

pnpm --filter @workspace/api-server run typecheck
pnpm --filter @workspace/buildai run typecheck
pnpm --filter @workspace/api-server run build
PORT=5173 BASE_PATH=/ pnpm --filter @workspace/buildai run build
```

The frontend build emitted non-fatal sourcemap warnings for toast modules and a
large-chunk warning. These did not fail the build.

### API coverage

1. Privacy of public quote fields, status/revision locking, invalidation of old
   links, expiry, conflicting responses, and protected link creation.
2. Draft → reviewed transition; draft sharing rejected; public customer
   acceptance; scheduled job with customer name/phone/site/date; invoice creation;
   retries return the same job and invoice ID/number.
   Financial assertions: subtotal £20, VAT £4 at 20%, accepted total £24,
   deposit £6 at 25%, balance £18. Stored invoice total remains £24, not £30;
   the deposit is not added to the accepted total. Exactly one invoice is stored.
3. Decline response immutability, read-only public GET behavior, and failed-email
   retry state without duplicate decision history.

The API suite uses an Express test harness and fixture insertion; it is not a
full authenticated browser journey from CRM customer creation. It does not prove
cross-company or per-user authorization, production delivery, or restart safety.
Outbound email configuration is removed by the test harness.

### Browser coverage

All API responses/writes were intercepted with fictional fixtures; browser tests
did not write to the application database.

1. Create Quote from job: name, phone, email, billing/site address, scope, jobId,
   contactId, and saved customer email.
2. Create Invoice from job: name, linked email, site, description and jobId;
   £100 net plus 20% VAT produces a £120 invoice payload.
3. Accepted-quote invoice conversion is separate from direct invoice creation;
   a second forced click while pending produces only one conversion request.
4. A 390×844 viewport displays header and empty-state creation actions.

Viewport emulation is **not physical iPhone testing**. The browser invoice test
does not independently assert the displayed phone. Invoices retain the contact
indirectly through jobId; the invoice-create payload does not contain contactId.
No assertion here implies a browser-to-real-DB end-to-end pass.

## Failures encountered and resolution

- Initial PostgreSQL startup: missing system Unix-socket directory. Used a
  temporary socket directory without changing database identity requirements.
- A detached server did not survive its shell lifetime. Ran the temporary
  database as a tracked foreground background-shell process.
- Initial Vite launch/build: missing required PORT/BASE_PATH. Supplied local
  test process values, not persistent workspace overrides.
- Initial browser attempt: 4 launch failures, 0 tests passed because bundled
  Chromium lacked libglib. Re-ran with installed system Chromium: 4/4 passed.
- Frontend typecheck: 2 missing-queryKey errors. Added the generated marketing
  query-key helper to both existing callers; typecheck then passed.

## Remaining gates

- No live fictional-data API preview was connected to this disposable database.
  The passing UI checks used an isolated Vite server with intercepted APIs.
  The normal web workflow was restarted after the frontend changes and its
  unauthenticated landing page rendered at 390×844 without browser errors.
  That landing-page screenshot is not evidence of a signed-in workflow or a
  verified fictional-data backend.
- No physical iPhone, real delivery, payment, Xero, or voice checks were run.
- The temporary single-company guard is not tenant authentication. Individual
  company identities, tenant-scoped authorization, cross-company read/write
  isolation tests, and security review remain release blockers.
- These results do not reconcile pending GitHub PRs or approve publishing.
- No owner permission was needed to provision this local test database.
  The task tracker still reported 16 concurrency-blocked pending tasks and no
  active task; no duplicate tasks were submitted.

## Update — 9 December 2026

### Checkout and integration state

- Current review branch: `review/crewon-isolated-v1-validation`.
- HEAD remains `0057d2f4451332126e352ad1a3c5bb92e92b0615`; the recovery changes
  are uncommitted in this branch. No main merge, GitHub PR edit, publish, or
  deployment was performed.
- PR #15 Quick Actions and PR #16 Quotes to Chase are present in this working
  copy. The GitHub drafts were not merged or changed.
- Task #165 is the active recovery assignment. Task #77 remains listed as
  active; this work did not resume or edit it.

### Latest verification

| Check | Result |
| --- | --- |
| API workflow and financial integration suite | **12 passed, 0 failed, 0 skipped** |
| API isolation guard unit tests | **4 passed, 0 failed, 0 skipped** |
| Mocked browser tests | **19 passed, 0 failed** |
| Frontend typecheck | passed |
| API typecheck | passed |
| Frontend build | passed, with non-fatal sourcemap and large-chunk warnings |
| API build | passed |
| Git diff whitespace check | passed |
| Development API health endpoint | HTTP 200 |

The browser suite used 390×844 viewport emulation with fictional fixtures and
intercepted API requests. This is not a physical iPhone test and did not write
to the application database. The unauthenticated development landing page
rendered; signed-in flows were tested with mocked browser data.

The disposable PostgreSQL target was rechecked after all API tests:
`crewon_disposable_test`, role `crewontest`, loopback `127.0.0.1:55439`,
non-superuser. Company, contact, quote, job, invoice, delivery-attempt,
email-thread and contact-site counts were all zero. The temporary PostgreSQL
process was stopped.

API coverage now includes reviewed quote send with PDF/link and recipient
validation, invoice send with the correct linked record and idempotent retry,
approved inbox reply and invalid-recipient rejection, and fictional Tradify
customer/site import preview and contact association. All email sends used an
injected mock provider; no real email or SMS was sent.

### Configuration and release gates

- Resend is not configured: `RESEND_API_KEY`, `RESEND_FROM_EMAIL`, and
  `RESEND_WEBHOOK_SECRET` are required. The UI now blocks sending and shows
  setup instructions until the sender is verified.
- Invoice/deposit payment checkout is not implemented or configured. The
  invoice screen explicitly distinguishes this from CREWON subscription billing.
- QuickBooks/Xero connection and export code exists, but no live OAuth setup or
  export was tested. Tradify customer/site CSV import code exists and passed
  the fictional disposable-DB checks above.
- Quotes to Chase is a read-only suggestion queue at days 2, 5 and 10; it does
  not schedule or send messages. Existing post-job marketing drafts require
  manual approval, but no per-contact consent/opt-out field was found, so new
  automated messaging remains unimplemented.
- Missed-call textback, appointment reminders, on-my-way messages, customer
  review requests and a full cross-channel conversation timeline are not
  verified live features. Calendar job sync is not customer appointment booking.
- Individual company authentication and cross-company data isolation remain
  release blockers. No physical iPhone, real provider delivery, payment, Xero,
  QuickBooks or published-version test was run.

### Workflow migration caveat

Restarting the managed API workflow caused its normal startup to log
`Database migrations applied` against that workflow's configured database. The
isolated API test suite was separately pinned to the disposable database, but
the workflow's configured database was not inspected, so the exact migration
effects and existing data state are unknown. No production database was queried.
