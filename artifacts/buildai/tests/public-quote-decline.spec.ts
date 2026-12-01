import { expect, test } from "@playwright/test";

test("customer can decline from the secure quote page without GET recording a response", async ({ page }) => {
  let posts = 0;
  let submitted: { action?: string; revision?: number; message?: string } | null = null;
  const reviewed = {
    id: 4242, title: "Replace kitchen lights", revision: 3, status: "reviewed",
    customerName: "Fictional Customer", siteAddress: "Test Site", scope: "Replace two fittings",
    assumptions: "", exclusions: "", paymentTerms: "Balance on completion", validUntil: "2099-12-31",
    vatNumber: "", expired: false, changeRequest: null, respondedAt: null, responseReason: null,
    subtotal: 100, vatPercent: 20, vatAmount: 20, total: 120, depositAmount: 0, balance: 120,
    company: { name: "Fictional Electrical", address: null, phone: null, email: null, logoUrl: null, quoteAccentColor: "#123456", quoteTagline: null, quoteFooterText: null },
    sections: [{ title: "Work", items: [{ description: "Test fitting", quantity: 2, unit: "item", unitPrice: 50, total: 100 }] }],
  };
  await page.route("**/api/public/quotes/test-token", async route => {
    if (route.request().method() === "GET") {
      return route.fulfill({ json: reviewed });
    }
    posts += 1;
    submitted = route.request().postDataJSON();
    return route.fulfill({ json: { ...reviewed, revision: 4, status: "declined", respondedAt: "2026-12-01T10:00:00.000Z", responseReason: submitted.message } });
  });
  await page.goto("/quote/accept/test-token");
  await expect(page.getByTestId("text-public-total")).toContainText("£120.00");
  await expect(page.getByTestId("button-decline")).toBeVisible();
  expect(posts).toBe(0);
  await page.getByTestId("button-decline").click();
  await page.getByTestId("input-decline-reason").fill("Timing does not work");
  await page.getByTestId("button-confirm-decline").click();
  await expect(page.getByTestId("text-declined")).toContainText("recorded for the contractor");
  expect(posts).toBe(1);
  expect(submitted).toEqual({ action: "decline", revision: 3, message: "Timing does not work" });
});

test("customer can confirm acceptance against the exact quote revision", async ({ page }) => {
  let submitted: { action?: string; revision?: number } | null = null;
  const reviewed = {
    id: 4243, title: "Repair test socket", revision: 7, status: "reviewed",
    customerName: "Fictional Customer", siteAddress: "Test Site", scope: "Replace a socket",
    assumptions: "", exclusions: "", paymentTerms: "Balance on completion", validUntil: "2099-12-31",
    vatNumber: "", expired: false, changeRequest: null, respondedAt: null, responseReason: null,
    subtotal: 80, vatPercent: 20, vatAmount: 16, total: 96, depositAmount: 0, balance: 96,
    company: { name: "Fictional Electrical", address: null, phone: null, email: null, logoUrl: null, quoteAccentColor: "#123456", quoteTagline: null, quoteFooterText: null },
    sections: [{ title: "Work", items: [{ description: "Replace socket", quantity: 1, unit: "item", unitPrice: 80, total: 80 }] }],
  };
  await page.route("**/api/public/quotes/accept-token", async route => {
    if (route.request().method() === "GET") return route.fulfill({ json: reviewed });
    submitted = route.request().postDataJSON();
    return route.fulfill({ json: { ...reviewed, revision: 8, status: "accepted", respondedAt: "2026-12-01T11:00:00.000Z" } });
  });
  await page.goto("/quote/accept/accept-token");
  await page.getByTestId("button-accept").click();
  await expect(page.getByTestId("button-confirm-accept")).toBeVisible();
  await page.getByTestId("button-confirm-accept").click();
  await expect(page.getByTestId("text-accepted")).toContainText("acceptance has been recorded");
  expect(submitted).toEqual({ action: "accept", revision: 7 });
});
