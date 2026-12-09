import { expect, test } from "@playwright/test";

test.use({ viewport: { width: 390, height: 844 } });

test("Control Centre puts the next visit and quick actions ahead of totals on a phone", async ({ page }) => {
  const future = (days: number) => new Date(Date.now() + days * 86400000).toISOString();
  await page.route("**/api/**", async route => {
    const path = new URL(route.request().url()).pathname;
    if (path === "/api/auth/check") return route.fulfill({ json: { authenticated: true } });
    if (path === "/api/company") return route.fulfill({ json: { name: "Example Electrical" } });
    if (path === "/api/jobs") return route.fulfill({ json: [
      { id: 62, title: "Later visit", scheduledAt: future(3), status: "scheduled" },
      { id: 63, title: "Cancelled visit", scheduledAt: future(1), status: "cancelled" },
      { id: 64, title: "Kitchen sockets", scheduledAt: future(2), status: "scheduled", contactName: "Example customer" },
    ] });
    if (path === "/api/invoices") return route.fulfill({ status: 503, json: { error: "Unavailable" } });
    if (path.includes("summary") || path.includes("readiness")) return route.fulfill({ status: 503, json: { error: "Unavailable" } });
    return route.fulfill({ json: [] });
  });
  await page.goto("/dashboard");
  const next = page.getByTestId("control-next-job");
  await expect(next).toContainText("Kitchen sockets");
  await expect(next.getByRole("link", { name: "Open job" })).toHaveAttribute("href", "/jobs/64");
  await expect(page.getByRole("link", { name: "New job", exact: true }).first()).toHaveAttribute("href", "/jobs?create=1");
  const totals = page.getByRole("region", { name: "Business totals" });
  await expect(totals).toContainText("Invoices data unavailable");
  expect((await next.boundingBox())!.y).toBeLessThan((await totals.boundingBox())!.y);
});
