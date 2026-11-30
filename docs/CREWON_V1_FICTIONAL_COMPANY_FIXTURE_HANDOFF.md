# CREWON V1 — verified fictional company for quote integration tests

**Status: code committed; not run or integrated by Replit yet.**

This patch fixes a specific failure: the existing single-company pilot middleware correctly returns HTTP 503 when the disposable test database has **zero company records**. Quote acceptance and conversion tests therefore never reach the rest of the workflow. We must seed **exactly one fictional company** in a positively verified disposable database, not disable the security middleware or use the real app's company row.

## What the patch does

- Adds a test-only database identity check before **any** fixture writes. It requires an explicit opt-in variable, non-production mode, and exact matches for the connection URL **and** PostgreSQL's live-reported database name, role, server address, port and non-superuser status.
- Only allows the dedicated test database `crewon_disposable_test`, unprivileged test role `crewontest`, and loopback `127.0.0.1`; requires the verified throwaway port in `CREWON_DISPOSABLE_TEST_PORT`.
- Refuses to insert anything if the disposable database has **any** existing company. A fresh DB should have only the migrated schema, no company, contacts, quotes, jobs or invoices.
- Creates exactly one fictional company in the API integration test's setup hook, references its generated ID in the fictional quote, and removes the test company after test quotes, jobs and invoices.
- Leaves the **production business setup, CRM import, quote conversion, authentication, schema and live app unchanged**. Never weakens `requireSingleCompanyPilot`.

## Replit integration instructions

1. Preserve Replit's latest local branch and its working database guard / isolation probe. Reconcile only the new test-only fixture code from this draft PR, **without resetting or overwriting newer work**. The Replit suite may have more extensive tests than the GitHub branch.
2. Provision a truly disposable local PostgreSQL instance, restrict it to loopback, create only the database `crewon_disposable_test` with non-superuser role `crewontest`, run schema migrations against that database, and positively check its identity. **Never clone the production database or use real customer data.**
3. To deliberately opt in to test writes, pass `CREWON_ALLOW_DISPOSABLE_FIXTURES=YES_THIS_IS_DISPOSABLE` and `CREWON_DISPOSABLE_TEST_PORT` set to the test server's actual listening port. Set `DATABASE_URL` only for the isolated test process; do not override the ongoing app's real environment. Do not commit credentials or connection strings.
4. Run the quote acceptance integration suite using the isolated fixture environment, then verify: review → share → customer accept/request changes → job creation → invoice conversion → idempotent retries, total/VAT/deposit amounts, and no internal cost data exposed in public quotes. Record exact pass/fail outcomes.
5. **Separate browser traffic isolation is still required** before Playwright may make write-capable requests. Prove browser → dedicated API → disposable database using the identity probe, not only the API's environment settings. Stop if that cannot be proved.
6. Verify the disposable test DB has no left-over company, quote, job or invoice records when normal cleanup succeeds. Always destroy the whole disposable database after the run, even if a test fails.
7. Run API/front-end typechecks and the Fergus job progress tests, then view a fictional customer/quote/job on phone and desktop. No publication, production merge, real customer imports, payments, Xero live sync, or voice changes.

## Failure and security rules

- The test must fail **closed** when the opt-in flag, expected database/role/host/port or PostgreSQL-reported identity is missing or mismatched; do not weaken those checks to make a test pass.
- A second company must still cause private CRM and quote routes to reject requests in an independent disposable two-company security test.
- This patch is not multi-tenant authentication. Individual business accounts, roles, tenant isolation and end-to-end two-company testing remain release gates.
- Never use a live or shared staging PostgreSQL instance for write-capable test fixtures. Don't publish V1 until the customer-to-invoice workflow is demonstrably working and security-reviewed.

### Dependency chain

This branch is stacked on GitHub draft PR #13 (Fergus-style job progress strip), which itself depends on PR #12 (quote acceptance and invoice conversion), #11 (CRM guard/export), and #9 (Tradify import). Replit may already have some or all of those changes locally. **Apply and validate by diff, not blind branch checkout.**
