import { expect, test, type Page } from "@playwright/test";

const job = {
  id: 321,
  title: "Consumer unit replacement",
  description: "Replace the consumer unit and test circuits",
  status: "scheduled",
  scheduledAt: "2026-12-10T09:00:00.000Z",
  contactName: "Old customer snapshot",
  contactPhone: "07000000001",
  contactId: 24,
  assignedEngineer: null,
  companyId: 1,
  serviceType: "Electrical",
  address: "8 Site Road, York",
  notes: null,
  estimatedDuration: 120,
  estimatedValue: null,
  createdAt: "2026-12-01T09:00:00.000Z",
  updatedAt: "2026-12-01T09:00:00.000Z",
};

const contact = {
  id: 24,
  name: "Alex Morgan",
  phone: "07123456789",
  email: "alex@example.test",
  address: "4 Billing Street, York",
};

const company = {
  id: 1,
  name: "Fictional Electrical",
  phone: "01904 555 010",
  email: "office@example.test",
  address: "1 Office Road, York",
  timezone: "Europe/London",
  paymentTerms: "Balance on completion",
};

function installApiMocks(page: Page, acceptedQuote = false) {
  let quoteCreateBody: Record<string, unknown> | null = null;
  let invoiceCreateBody: Record<string, unknown> | null = null;
  let quoteConversionRequests = 0;

  const accepted = {
    id: 777,
    title: "Consumer unit replacement",
    status: "accepted",
    jobId: job.id,
    contactId: contact.id,
    materials: [],
    grandTotal: 600,
    totalIncVat: 600,
    revision: 2,
    createdAt: "2026-12-01T09:00:00.000Z",
    workflow: null,
  };

  page.route("**/api/**", async (route) => {
    const request = route.request();
    const url = new URL(request.url());
    const path = url.pathname;
    const method = request.method();

    if (method === "POST" && path === "/api/quotes") {
      quoteCreateBody = request.postDataJSON() as Record<string, unknown>;
      const body = quoteCreateBody;
      await route.fulfill({
        json: {
          ...body,
          id: 8801,
          status: "draft",
          revision: 1,
          createdAt: "2026-12-01T09:00:00.000Z",
          updatedAt: "2026-12-01T09:00:00.000Z",
        },
      });
      return;
    }

    if (method === "POST" && path === "/api/invoices") {
      invoiceCreateBody = request.postDataJSON() as Record<string, unknown>;
      const body = invoiceCreateBody;
      await route.fulfill({
        json: {
          ...body,
          id: 9901,
          invoiceNumber: "INV-9901",
          quoteId: null,
          status: "draft",
          createdAt: "2026-12-01T09:00:00.000Z",
        },
      });
      return;
    }

    if (method === "POST" && path === `/api/quotes/${accepted.id}/convert-invoice`) {
      quoteConversionRequests += 1;
      await new Promise((resolve) => setTimeout(resolve, 250));
      await route.fulfill({
        json: {
          id: 9902,
          invoiceNumber: "INV-9902",
          quoteId: accepted.id,
          jobId: job.id,
          clientName: contact.name,
          status: "draft",
          issueDate: "2026-12-01",
          dueDate: "2026-12-31",
          lineItems: [],
          subtotal: 500,
          vatPercent: 20,
          vatAmount: 100,
          total: 600,
          notes: "From accepted quote",
          createdAt: "2026-12-01T09:00:00.000Z",
        },
      });
      return;
    }

    if (method !== "GET") {
      await route.fulfill({ status: 204 });
      return;
    }

    if (path === "/api/auth/check") return route.fulfill({ json: { authenticated: true } });
    if (path === "/api/company") return route.fulfill({ json: company });
    if (path === "/api/jobs/321") return route.fulfill({ json: job });
    if (path === "/api/jobs") return route.fulfill({ json: [job] });
    if (path === "/api/contacts") return route.fulfill({ json: [contact] });
    if (path === "/api/quotes") return route.fulfill({ json: acceptedQuote ? [accepted] : [] });
    if (path === "/api/invoices") return route.fulfill({ json: [] });
    return route.fulfill({ json: [] });
  });

  return {
    getQuoteCreateBody: () => quoteCreateBody,
    getInvoiceCreateBody: () => invoiceCreateBody,
    getQuoteConversionRequests: () => quoteConversionRequests,
  };
}

test("job quote action reuses From job and saves the job/contact links", async ({ page }) => {
  const api = installApiMocks(page);
  await page.goto("/jobs/321");
  await page.getByTestId("button-create-job-quote").click();
  await expect(page).toHaveURL(/\/quotes\?jobId=321/);

  await expect(page.getByTestId("input-quote-title")).toHaveValue(job.title);
  await expect(page.getByTestId("input-customer-name")).toHaveValue(contact.name);
  await expect(page.getByTestId("input-customer-phone")).toHaveValue(contact.phone);
  await expect(page.getByTestId("input-customer-email")).toHaveValue(contact.email);
  await expect(page.getByTestId("input-billing-address")).toHaveValue(contact.address);
  await expect(page.getByTestId("input-site-address")).toHaveValue(job.address);
  await expect(page.getByTestId("input-scope")).toHaveValue(job.description);

  await page.getByTestId("button-save-quote").click();
  await expect.poll(() => api.getQuoteCreateBody()).not.toBeNull();
  const payload = api.getQuoteCreateBody()!;
  expect(payload.jobId).toBe(job.id);
  expect(payload.contactId).toBe(contact.id);
  expect((payload.workflow as { customerEmail: string }).customerEmail).toBe(contact.email);
});

test("job invoice action prefills editable details and submits a direct job invoice", async ({ page }) => {
  const api = installApiMocks(page);
  await page.goto("/jobs/321");
  await page.getByTestId("button-create-job-invoice").click();

  await expect(page.getByTestId("input-invoice-client-name")).toHaveValue(contact.name);
  await expect(page.getByTestId("text-invoice-job-reference")).toContainText("JOB-0321");
  await expect(page.getByTestId("text-invoice-job-reference")).toContainText(job.description);
  await expect(page.getByTestId("text-invoice-job-site")).toContainText(job.address);
  await expect(page.getByTestId("text-invoice-linked-contact")).toContainText(contact.email);
  await expect(page.getByTestId("input-invoice-line-0-description")).toHaveValue(job.description);

  await page.getByTestId("input-invoice-line-0-price").fill("100");
  await page.getByTestId("button-submit-invoice").click();
  await expect.poll(() => api.getInvoiceCreateBody()).not.toBeNull();
  const payload = api.getInvoiceCreateBody()!;
  expect(payload.jobId).toBe(job.id);
  expect(payload.clientName).toBe(contact.name);
  expect((payload.lineItems as Array<{ name: string }>)[0].name).toBe(job.description);
  expect(payload.notes).toContain("JOB-0321");
  expect(payload.notes).toContain(job.address);
  expect(payload.total).toBe(120);
});

test("job offers accepted-quote conversion separately from direct invoices", async ({ page }) => {
  const api = installApiMocks(page, true);
  await page.goto("/jobs/321");
  await page.getByTestId("tab-job-invoices").click();
  const convert = page.getByTestId(`button-convert-accepted-quote-${777}`);
  await expect(convert).toContainText("Create from quote");
  await expect(page.getByTestId("button-create-job-invoice")).toBeVisible();

  await convert.click();
  await expect(convert).toBeDisabled();
  await convert.click({ force: true });
  await expect.poll(() => api.getQuoteConversionRequests()).toBe(1);
  expect(api.getInvoiceCreateBody()).toBeNull();
});

test("empty document tabs keep contextual create actions visible on mobile", async ({ page }) => {
  installApiMocks(page);
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto("/jobs/321");

  await expect(page.getByTestId("button-create-job-quote")).toBeVisible();
  await expect(page.getByTestId("button-create-job-invoice")).toBeVisible();
  await page.getByTestId("tab-job-quotes").click();
  await expect(page.getByTestId("button-create-job-quote-empty")).toBeVisible();
  await page.getByTestId("tab-job-invoices").click();
  await expect(page.getByTestId("button-create-job-invoice-empty")).toBeVisible();
});
