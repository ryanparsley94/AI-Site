import { expect, test } from "@playwright/test";

test.describe("Quick actions navigation", () => {
  test.beforeEach(async ({ page }) => {
    // Navigation-only test: synthetic responses, no database or outgoing email.
    await page.route("**/api/**", async (route) => {
      const path = new URL(route.request().url()).pathname;
      const value = path === "/api/auth/check" ? { authenticated: true }
        : path === "/api/company" ? { name: "Fictional Trades Ltd" }
        : path.includes("count") ? { count: 0 }
        : [];
      await route.fulfill({ json: value });
    });
  });

  test("phone launch, filter and customer navigation require no hidden menu", async ({ page }) => {
    await page.setViewportSize({ width: 390, height: 844 });
    await page.goto("/dashboard");

    const open = page.getByTestId("button-mobile-quick-actions");
    await expect(open).toBeVisible();
    expect((await open.boundingBox())?.height).toBeGreaterThanOrEqual(44);
    await open.click();
    await expect(page.getByRole("dialog", { name: "Quick actions" })).toBeVisible();

    await page.getByTestId("quick-actions-search").fill("customer");
    await expect(page.getByTestId("quick-action-customers")).toBeVisible();
    await expect(page.getByTestId("quick-action-invoices")).toHaveCount(0);
    await page.getByTestId("quick-action-customers").click();

    await expect(page).toHaveURL(/\/contacts(?:\?|$)/);
    await expect(page.getByRole("dialog", { name: "Quick actions" })).toHaveCount(0);
    await expect(page.getByTestId("mobile-nav-customers")).toHaveAttribute("aria-current", "page");
    expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
  });

  test("desktop keyboard shortcut is reversible; job action deep-links to creation", async ({ page }) => {
    await page.setViewportSize({ width: 1280, height: 820 });
    await page.goto("/dashboard");
    await expect(page.getByTestId("button-desktop-quick-actions")).toBeVisible();

    await page.keyboard.press("Control+k");
    await expect(page.getByRole("dialog", { name: "Quick actions" })).toBeVisible();
    await page.keyboard.press("Escape");
    await expect(page.getByRole("dialog", { name: "Quick actions" })).toHaveCount(0);

    await page.getByTestId("button-desktop-quick-actions").click();
    const newJob = page.getByTestId("quick-action-new-job");
    await expect(newJob).toHaveAttribute("href", "/jobs?create=1");
    await newJob.click();
    await expect(page).toHaveURL(/\/jobs\?create=1/);
  });
});
