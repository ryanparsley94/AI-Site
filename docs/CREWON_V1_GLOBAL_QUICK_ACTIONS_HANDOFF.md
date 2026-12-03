# CREWON V1 — global Quick Actions UX slice (3 Dec 2026)

**Status: implemented in GitHub draft PR, not yet validated in Replit or published.**

## Why

The owner reported too much friction navigating the Home screen, Customers, Jobs, Quotes and Invoices. Replit is separately implementing **Task #77** for the larger Home/Customers redesign and actual email sending. This patch deliberately **does not touch** `dashboard.tsx`, `contacts.tsx`, `quotes.tsx` or `invoices.tsx`, to avoid colliding with Task #77.

## Actual code

- One new accessible Quick Actions dialog available from the mobile header and a small authenticated desktop toolbar on every signed-in screen.
- Searchable shortcuts to **New job**, **Customers**, **Quotes**, **Invoices**, **Schedule**, **Tasks** and **Email inbox**. Each link goes to an existing route, and the New job link uses the app's already supported creation deep-link.
- Honest navigation language: the customer, quote and invoice links open their existing pages, where the user chooses New; they do **not** silently create or send records, charge money, or bypass existing record association.
- Phone's bottom navigation now links directly to **Customers** instead of **Sales**; Sales remains accessible through More navigation and the sidebar.
- Ctrl+K/⌘K opens the menu on desktop; Escape closes it. The menu closes when selecting a destination and has a keyboard-focusable text filter. Touch targets are at least 44px.
- Added synthetic-API Playwright coverage for mobile search/customer navigation and desktop keyboard shortcut/job creation link; updated the existing mobile-nav regression to expect Customers.

## Handover order

1. **Do not interrupt Replit Task #77**. Its work includes the Home/Customers redesign and sending quote/invoice emails. Finish and capture its tests first.
2. Compare this patch to the **newer Replit branch**, not to the old PR #14 snapshot. Cherry-pick/reconcile only the Quick Actions component, `app-layout.tsx` change and two small test changes if still applicable; do not overwrite its app shell or any newer navigation.
3. Run frontend typecheck and build, and Playwright `global-quick-actions.spec.ts` plus `mobile-usability.spec.ts` using **mocked** API responses. These tests should not access a database or send emails.
4. Manual check on 320px, 390px, 768px and desktop widths: no horizontal document overflow; quick menu opens/closes; keyboard and touch buttons work; dialog focus remains inside; correct URLs and active nav states; "New job" opens existing creation UI; Sales is still findable in More.
5. If Task #77 has already implemented a better equivalent Quick Actions experience, **do not duplicate it**: report the overlap, adopt just useful test cases, and close this draft PR without merging.
6. Do not publish automatically, copy real customer data, reconfigure sender accounts, or weaken security. Replit's isolated DB and per-company authorisation release gates remain separate requirements.

## Known limitations

This is a **navigation improvement**, not a claim that quote/invoice email delivery or payment checkout is finished. It makes workflows easier to find; a user still reviews all recipient information, pricing and actions on the destination screen. No automated test was run from GitHub; Replit must supply verification.
