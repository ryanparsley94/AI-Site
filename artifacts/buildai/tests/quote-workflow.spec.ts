import { test, expect, type Page } from "@playwright/test";
import { execFileSync } from "node:child_process";
import { blankQuoteWorkflow } from "@workspace/api-zod";

const company = {
  id: 1, name: "Quote Fixture Electrical", phone: "020 0000 0000",
  email: "office@example.test", address: "10 Sample Road",
  timezone: "Europe/London", createdAt: "2026-10-08T12:00:00Z",
  quoteTemplate: "classic", quoteAccentColor: "#c83a52",
};

function draftRecord(id: number, workflow = blankQuoteWorkflow(), title = "Fixture quote") {
  return {
    id, title, status: "draft", createdAt: "2026-10-08T12:00:00Z", revision: 1,
    workflow, materials: [], grandTotal: 0, marginAmount: null,
    vatPercent: 20, vatAmount: 0, totalIncVat: 0,
  };
}

async function installApi(page: Page, initial: Record<string, unknown>[] = [], forcedConflicts: number[] = []) {
  let quotes = [...initial] as Array<Record<string, any>>;
  let writes = 0;
  const bodies: unknown[] = [];
  let nextId = 900;
  await page.route("**/api/**", async route => {
    const request = route.request();
    const path = new URL(request.url()).pathname;
    const method = request.method();
    if (method !== "GET") {
      writes++;
      try { bodies.push(request.postDataJSON()); } catch { /* request has no JSON body */ }
    }

    if (path === "/api/auth/check") {
      await route.fulfill({ json: { authenticated: true } });
      return;
    }
    if (path === "/api/company") {
      await route.fulfill({ json: company });
      return;
    }
    if (path === "/api/quotes" && method === "GET") {
      await route.fulfill({ json: quotes });
      return;
    }
    if (/\/api\/quotes\/\d+\/history$/.test(path)) {
      await route.fulfill({ json: [] });
      return;
    }
    if (path === "/api/quotes" && method === "POST") {
      const data = request.postDataJSON();
      const created = {
        ...draftRecord(nextId++, data.workflow, data.title),
        ...data,
        status: data.status ?? "draft",
        revision: 1,
      };
      quotes = [created, ...quotes];
      await route.fulfill({ status: 201, json: created });
      return;
    }
    const quoteMatch = path.match(/^\/api\/quotes\/(\d+)$/);
    if (quoteMatch && method === "PATCH") {
      const current = quotes.find(q => q.id === Number(quoteMatch[1]));
      const data = request.postDataJSON();
      if (!current || forcedConflicts.includes(Number(quoteMatch[1])) || data.revision !== current.revision) {
        await route.fulfill({ status: 409, json: { error: "This quote changed in another session. Reload it before saving." } });
        return;
      }
      const status = data.status ?? (current.status === "reviewed" && data.workflow ? "draft" : current.status);
      const updated = { ...current, ...data, status, revision: current.revision + 1 };
      quotes = quotes.map(q => q.id === updated.id ? updated : q);
      await route.fulfill({ json: updated });
      return;
    }
    await route.fulfill({ json: path.includes("count") ? { count: 0 } : [] });
  });
  return {
    writes: () => writes,
    bodies: () => bodies,
    quote: (id: number) => quotes.find(q => q.id === id),
  };
}

async function startBlank(page: Page) {
  await page.goto("/quotes");
  await page.getByTestId("button-new-quote").click();
  await page.getByTestId("button-start-quote").click();
  await expect(page.getByTestId("quote-editor")).toBeVisible();
}

test("legacy quote stays unchanged until explicit save and shows its rebuild warning", async ({ page }) => {
  const legacy = {
    id: 702, title: "Old customer quote", status: "draft",
    createdAt: company.createdAt, revision: 3, materials: [
      { name: "Legacy cable", quantity: 2, unit: "item", unitPrice: 20 },
    ],
    grandTotal: 100, marginAmount: null, vatPercent: 20, vatAmount: 20, totalIncVat: 120,
  };
  const api = await installApi(page, [legacy]);
  page.on("dialog", dialog => dialog.accept());
  await page.goto("/quotes");
  await page.getByTestId("button-open-702").click();
  await expect(page.getByTestId("notice-legacy")).toContainText("Older quote");
  await expect(page.getByTestId("notice-legacy")).toContainText("Nothing is rewritten until you save");
  expect(api.writes()).toBe(0);
  await page.getByTestId("input-quote-title").fill("Edited old customer quote");
  expect(api.writes()).toBe(0);
  await page.getByTestId("button-save-quote").click();
  await expect.poll(() => api.quote(702)?.workflow).toBeTruthy();
  expect(api.quote(702)?.status).toBe("draft");
});

test("a zero-value draft can be saved without inventing priced lines", async ({ page }) => {
  const api = await installApi(page);
  await startBlank(page);
  await page.getByTestId("input-quote-title").fill("Unpriced test draft");
  await page.getByTestId("button-save-quote").click();
  await expect.poll(() => api.bodies().length).toBeGreaterThan(0);
  const submitted = api.bodies()[0] as any;
  expect(submitted.workflow.sections.flatMap((s: any) => s.items)).toHaveLength(0);
  expect(submitted.status).toBeUndefined();
});

test("manual item totals and all deposit modes use exact penny rounding", async ({ page }) => {
  await installApi(page);
  await startBlank(page);
  await page.getByTestId("input-quote-title").fill("Penny rounding fixture");
  await page.getByTestId("button-add-materials-work").click();
  const row = page.locator('[data-testid^="row-item-"]').first();
  const rowId = (await row.getAttribute("data-testid"))!.replace("row-item-", "");
  await page.getByTestId(`input-desc-${rowId}`).fill("Fixture cable");
  await page.getByTestId(`input-qty-${rowId}`).fill("3");
  await page.getByTestId(`input-cost-${rowId}`).fill("1.11");
  await page.getByTestId(`input-sell-${rowId}`).fill("2.335");
  await expect(page.getByTestId(`text-line-total-${rowId}`)).toHaveText("£7.02");
  const mode = page.getByTestId("select-deposit-mode");
  await mode.selectOption("none");
  await expect(page.getByTestId("text-total-bar")).toHaveText("£8.42");
  await expect(page.locator('[data-testid="quote-editor"]')).not.toContainText("Deposit due");

  await mode.selectOption("materials");
  await page.getByTestId("input-deposit-value").fill("50");
  await expect(page.getByTestId("text-total-bar")).toHaveText("£8.42");
  await expect(page.locator('[data-testid="quote-editor"]')).toContainText("£4.21");
  await page.getByTestId("input-deposit-value").fill("100");
  await expect(page.locator('[data-testid="quote-editor"]')).toContainText("£8.42");

  await mode.selectOption("fixed");
  await page.getByTestId("input-deposit-value").fill("2");
  await expect(page.locator('[data-testid="quote-editor"]')).toContainText("£2.00");
  await expect(page.locator('[data-testid="quote-editor"]')).toContainText("£6.42");

  await mode.selectOption("percentage");
  await page.getByTestId("input-deposit-value").fill("25");
  await expect(page.locator('[data-testid="quote-editor"]')).toContainText("£2.11");
  await expect(page.locator('[data-testid="quote-editor"]')).toContainText("£6.31");
});

test("customer preview and downloaded PDF show selling prices but not private costs", async ({ page }, testInfo) => {
  const workflow = blankQuoteWorkflow();
  workflow.customerName = "Test Client";
  workflow.sections = [{ id: "work", title: "Fixtures", items: [{
    id: "private-material", type: "materials", description: "Customer-visible fitting",
    quantity: 2, unit: "each", costPrice: 7.43, sellPrice: 20,
    source: "PRIVATE-TEST-SUPPLIER", sourceUrl: "https://private.invalid/item",
  }] }];
  const record = draftRecord(703, workflow, "PDF privacy fixture");
  const api = await installApi(page, [record]);
  await page.goto("/quotes");
  await page.getByTestId("button-open-703").click();
  await page.getByTestId("tab-customer").click();
  const preview = page.getByTestId("customer-preview");
  await expect(preview).toContainText("Customer-visible fitting");
  await expect(preview).toContainText("£40.00");
  await expect(preview).not.toContainText("7.43");
  await expect(preview).not.toContainText("PRIVATE-TEST-SUPPLIER");
  await expect(preview).not.toContainText("Your cost");

  const downloadPromise = page.waitForEvent("download");
  await page.getByTestId("button-download-pdf").click();
  const download = await downloadPromise;
  const output = testInfo.outputPath("customer-quote.pdf");
  await download.saveAs(output);
  const pdfText = execFileSync("pdftotext", ["-layout", output, "-"], { encoding: "utf8" });
  expect(pdfText).toContain("Customer-visible fitting");
  expect(pdfText).toContain("40.00");
  for (const privateValue of ["7.43", "PRIVATE-TEST-SUPPLIER", "private.invalid", "Your cost", "Profit"]) {
    expect(pdfText).not.toContain(privateValue);
  }
  expect(api.writes()).toBe(0);
});

test("reviewed edits reset to draft, and accepted quotes become read-only", async ({ page }) => {
  await installApi(page);
  page.on("dialog", dialog => dialog.accept());
  await startBlank(page);
  await page.getByTestId("input-quote-title").fill("Review and lock fixture");
  await page.getByTestId("input-customer-name").fill("Test customer");
  await page.getByTestId("input-customer-phone").fill("020 0000 0000");
  await page.getByTestId("input-site-address").fill("1 Test Street");
  await page.getByTestId("input-scope").fill("Install test fitting");
  await page.getByTestId("input-payment-terms").fill("Due on completion");
  await page.getByTestId("input-valid-until").fill("2099-12-31");
  await page.getByTestId("button-add-labour-work").click();
  const rowId = (await page.locator('[data-testid^="row-item-"]').first().getAttribute("data-testid"))!.replace("row-item-", "");
  await page.getByTestId(`input-desc-${rowId}`).fill("Test labour");
  await page.getByTestId(`input-qty-${rowId}`).fill("1");
  await page.getByTestId(`input-sell-${rowId}`).fill("10");
  await page.getByTestId("button-mark-reviewed").click();
  await expect(page.getByTestId("badge-quote-status")).toContainText("Reviewed");
  await expect(page.getByTestId("button-accept-quote")).toBeEnabled();

  await page.getByTestId("input-scope").fill("Updated test scope");
  await page.getByTestId("button-save-quote").click();
  await expect(page.getByTestId("badge-quote-status")).toContainText("Draft");
  await expect(page.getByTestId("button-accept-quote")).toBeDisabled();

  await page.getByTestId("button-mark-reviewed").click();
  await expect(page.getByTestId("button-accept-quote")).toBeEnabled();
  await page.getByTestId("button-accept-quote").click();
  await expect(page.getByTestId("notice-locked")).toBeVisible();
  await expect(page.getByTestId("input-quote-title")).toBeDisabled();
  await expect(page.getByTestId("button-mark-reviewed")).toHaveCount(0);
});

test("stale quote edits are rejected without changing the saved record", async ({ page }) => {
  const original = draftRecord(704, blankQuoteWorkflow(), "Untouched fixture");
  original.revision = 2;
  const api = await installApi(page, [original], [704]);
  await page.goto("/quotes");
  await page.getByTestId("button-open-704").click();
  await page.getByTestId("input-quote-title").fill("Stale edit attempt");
  await page.getByTestId("button-save-quote").click();
  await expect(page.getByText("This quote was changed elsewhere. Reload it before saving.", { exact: true })).toBeVisible();
  expect(api.quote(704)?.title).toBe("Untouched fixture");
  expect(api.quote(704)?.revision).toBe(2);
});

test("accepted-quote invoices show penny-rounded saved lines and cannot be repriced", async ({ page }) => {
  const workflow = blankQuoteWorkflow();
  workflow.customerName = "Disposable conversion fixture";
  workflow.sections = [{ id: "test-work", title: "Penny test lines", items: [
    { id: "materials-1", type: "materials", description: "Fixture material", quantity: 3, unit: "each", costPrice: 0.12, sellPrice: 0.335 },
    { id: "labour-1", type: "labour", description: "Fixture labour", quantity: 1.5, unit: "hours", costPrice: 3.01, sellPrice: 12.345 },
    { id: "other-1", type: "other", description: "Fixture allowance", quantity: 2.25, unit: "item", costPrice: 0.04, sellPrice: 0.111 },
  ] }];
  const quote = { ...draftRecord(800, workflow, "Accepted penny fixture"), status: "accepted", revision: 8 };
  const invoice = {
    id: 901, invoiceNumber: "INV-0901", status: "draft", issueDate: "2026-10-28",
    dueDate: "2026-11-27", clientName: "Disposable conversion fixture", quoteId: 800, jobId: null,
    lineItems: [
      { name: "Fixture material", quantity: 3, unit: "each", unitPrice: 0.34, total: 1.02 },
      { name: "Fixture labour", quantity: 1.5, unit: "hours", unitPrice: 12.35, total: 18.53 },
      { name: "Fixture allowance", quantity: 2.25, unit: "item", unitPrice: 0.11, total: 0.25 },
    ],
    subtotal: 19.8, vatPercent: 20, vatAmount: 3.96, total: 23.76,
    notes: "Deposit requested: £5.94. Deposit is part of the total.",
    createdAt: "2026-10-28T12:00:00Z",
  };
  await page.route("**/api/**", async route => {
    const path = new URL(route.request().url()).pathname;
    const json = path === "/api/auth/check" ? { authenticated: true }
      : path === "/api/company" ? company
      : path === "/api/invoices" ? [invoice]
      : path === "/api/invoices/901" ? invoice
      : path === "/api/quotes/800" ? quote
      : path.includes("count") ? { count: 0 } : [];
    await route.fulfill({ json });
  });
  await page.goto("/invoices");
  await page.getByRole("button", { name: /INV-0901/ }).click();
  await expect(page.getByText("Prices are fixed to the accepted quote. Create a revised quote for variations; the deposit remains part of the invoice total.")).toBeVisible();
  const labourRow = page.getByRole("row").filter({ hasText: "Fixture labour" });
  await expect(labourRow.locator("td").nth(3)).toHaveText("£18.53");
  await expect(page.getByText("£23.76", { exact: true }).last()).toBeVisible();
  await expect(page.locator("table tbody tr input")).toHaveCount(0);
  await expect(page.getByRole("button", { name: "Add line" })).toHaveCount(0);
});


test("reviewed quote exposes send from its editor without sending on open", async ({ page }) => {
  const api = await installApi(page, [{ ...draftRecord(811, blankQuoteWorkflow(), "Review fixture"), status: "reviewed" }]);
  await page.goto("/quotes");
  await page.getByTestId("button-open-811").click();
  await expect(page.getByTestId("quote-editor")).toBeVisible();
  await page.getByTestId("button-send-quote-811").click();
  await expect(page.getByRole("dialog", { name: "Review quote email" })).toBeVisible();
  expect(api.writes()).toBe(0);
});

test("quote launched from a job waits for its linked customer details", async ({ page }) => {
  await installApi(page);
  await page.route("**/api/jobs", route => route.fulfill({ json: [{ id: 432, title: "Fixture socket work", description: "Replace a socket", address: "1 Test Site", contactId: 543, contactName: "Old cached name", contactPhone: "0000" }] }));
  let releaseContacts!: () => void;
  const gate = new Promise<void>(resolve => { releaseContacts = resolve; });
  await page.route("**/api/contacts", async route => {
    await gate;
    await route.fulfill({ json: [{ id: 543, name: "Fixture Customer", phone: "01234567890", email: "fixture@example.test", address: "2 Test Billing" }] });
  });
  await page.goto("/quotes?jobId=432");
  await expect(page.getByTestId("button-new-quote")).toBeVisible();
  await expect(page.getByTestId("quote-editor")).toHaveCount(0);
  releaseContacts();
  await expect(page.getByTestId("input-customer-name")).toHaveValue("Fixture Customer");
  await expect(page.getByTestId("input-customer-email")).toHaveValue("fixture@example.test");
  await expect(page.getByTestId("input-billing-address")).toHaveValue("2 Test Billing");
  await expect(page.getByTestId("input-site-address")).toHaveValue("1 Test Site");
});
