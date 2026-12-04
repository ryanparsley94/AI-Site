import { expect, test } from "@playwright/test";
import { quoteFollowUpSuggestions, type QuoteFollowUpSource } from "../src/lib/quote-follow-up-suggestions";

const NOW = new Date("2026-12-04T12:00:00.000Z");
const ago = (days: number) => new Date(NOW.getTime() - days * 86_400_000).toISOString();
const quote = (overrides: Partial<QuoteFollowUpSource> = {}): QuoteFollowUpSource => ({
  id: 42,
  title: "Consumer unit replacement",
  status: "reviewed",
  sharedAt: ago(2),
  respondedAt: null,
  contactId: 123,
  workflow: {
    customerName: "Fictional Customer",
    customerEmail: "fictional@example.invalid",
    validUntil: "2026-12-31",
  },
  ...overrides,
});

test("unanswered valid quote follows review-only day-2/day-5/day-10 windows", () => {
  const examples = [
    { days: 0, expected: null },
    { days: 1, expected: null },
    { days: 2, expected: "gentle" },
    { days: 4, expected: "gentle" },
    { days: 5, expected: "questions" },
    { days: 9, expected: "questions" },
    { days: 10, expected: "last-check" },
    { days: 14, expected: "last-check" },
    { days: 15, expected: null },
  ];
  for (const { days, expected } of examples) {
    const result = quoteFollowUpSuggestions([quote({ sharedAt: ago(days) })], NOW);
    expect(result[0]?.stage ?? null).toBe(expected);
  }
});

test("never propose chasing accepted, declined, changed, replied, future or expired quotes", () => {
  for (const status of ["draft", "accepted", "declined", "changes_requested", "invoiced"]) {
    expect(quoteFollowUpSuggestions([quote({ status })], NOW)).toEqual([]);
  }
  expect(quoteFollowUpSuggestions([quote({ respondedAt: ago(1) })], NOW)).toEqual([]);
  expect(quoteFollowUpSuggestions([quote({ sharedAt: ago(-1) })], NOW)).toEqual([]);
  expect(quoteFollowUpSuggestions([quote({ sharedAt: "not-a-date" })], NOW)).toEqual([]);
  expect(quoteFollowUpSuggestions([quote({ workflow: { validUntil: "2026-12-03" } })], NOW)).toEqual([]);
  expect(quoteFollowUpSuggestions([quote({ workflow: { validUntil: "not-a-date" } })], NOW)).toEqual([]);
});

test("requires explicit contact link and email; does not invent matching recipients", () => {
  const missing = quoteFollowUpSuggestions([quote({
    contactId: null, workflow: { customerName: "Alex Test", customerEmail: null, validUntil: "2026-12-31" },
  })], NOW);
  expect(missing).toHaveLength(1);
  expect(missing[0].needsContactReview).toBe(true);
  expect(missing[0].contactId).toBeNull();
  expect(missing[0].email).toBeNull();
  expect(missing[0].suggestedMessage).toContain("Hi Alex,");
});

test("follow-up queue uses only fictional mocked quotes, never sends or writes", async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  const writtenRequests: string[] = [];
  await page.route("**/api/**", async (route) => {
    const url = new URL(route.request().url());
    if (route.request().method() !== "GET") writtenRequests.push(url.pathname);
    const response = url.pathname === "/api/auth/check" ? { authenticated: true }
      : url.pathname === "/api/company" ? { name: "Fictional Ltd" }
      : url.pathname === "/api/quotes" ? [quote()]
      : url.pathname.includes("count") ? { count: 0 }
      : [];
    await route.fulfill({ json: response });
  });

  // Test date injection is applied before navigation; no real customer records.
  await page.clock.install({ time: NOW });
  await page.goto("/follow-ups");
  await expect(page.getByTestId("page-follow-ups")).toBeVisible();
  await expect(page.getByTestId("followups-not-automatic")).toContainText("nothing is sent automatically");
  await expect(page.getByTestId("followups-count")).toContainText("1 quote");
  await expect(page.getByTestId("followup-quote-42")).toContainText("Consumer unit replacement");
  await page.getByTestId("input-followups-filter").fill("not a customer");
  await expect(page.getByTestId("followup-quote-42")).toHaveCount(0);
  await page.getByTestId("input-followups-filter").fill("Fictional Customer");
  await expect(page.getByTestId("followup-quote-42")).toBeVisible();
  expect(writtenRequests).toEqual([]);
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
});
