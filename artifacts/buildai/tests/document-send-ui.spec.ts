import { expect, test } from "@playwright/test";

const contact = {
  id: 1,
  name: "Fictional Customer",
  phone: "07000 000001",
  email: "fictional.customer@example.invalid",
  address: "1 Fictional Street, Testville",
  type: "customer",
  notes: "",
  createdAt: "2026-12-01T09:00:00.000Z",
  updatedAt: "2026-12-01T09:00:00.000Z",
  emailThreads: [],
};
const job = {
  id: 2,
  title: "Consumer unit replacement",
  description: "Replace test consumer unit",
  contactName: contact.name,
  contactPhone: contact.phone,
  contactId: contact.id,
  serviceType: "Electrical",
  address: "2 Fictional Site Road, Testville",
  status: "scheduled",
  scheduledAt: "2026-12-11T09:00:00.000Z",
  createdAt: "2026-12-01T09:00:00.000Z",
  estimatedDuration: 120,
  estimatedValue: 1200,
};
const quote = {
  id: 11,
  title: "Consumer unit replacement",
  status: "reviewed",
  revision: 2,
  sharedAt: null,
  respondedAt: null,
  contactId: contact.id,
  jobId: job.id,
  callId: null,
  createdAt: "2026-12-01T09:00:00.000Z",
  updatedAt: "2026-12-01T09:00:00.000Z",
  totalIncVat: 1200,
  grandTotal: 1000,
  workflow: {
    customerName: contact.name,
    customerEmail: contact.email,
    customerPhone: contact.phone,
    billingAddress: contact.address,
    siteAddress: job.address,
    scope: job.description,
    assumptions: "",
    exclusions: "",
    paymentTerms: "Due on completion",
    validUntil: "2026-12-31",
    vatRegistered: true,
    vatNumber: "",
    vatPercent: 20,
    deposit: { mode: "percentage", value: 0 },
    sections: [{ id: "work", title: "Work", items: [] }],
  },
};
const invoice = {
  id: 21,
  invoiceNumber: "INV-0021",
  status: "draft",
  clientName: contact.name,
  quoteId: null,
  jobId: job.id,
  contactId: contact.id,
  issueDate: "2026-12-01",
  dueDate: "2026-12-31",
  lineItems: [{ name: "Consumer unit replacement", quantity: 1, unit: "job", unitPrice: 1000, total: 1000 }],
  subtotal: 1000,
  vatPercent: 20,
  vatAmount: 200,
  total: 1200,
  notes: "",
  createdAt: "2026-12-01T09:00:00.000Z",
};
const emailThread = {
  id: 31,
  subject: "Fictional quote question",
  fromName: contact.name,
  fromEmail: contact.email,
  bodyText: "Could you explain the deposit?",
  aiReply: "The deposit is shown in the attached quote.",
  editedReply: null,
  status: "pending",
  createdAt: "2026-12-01T09:00:00.000Z",
  contactId: contact.id,
};

test.beforeEach(async ({ page }) => {
  await page.route("**/api/**", async (route) => {
    const url = new URL(route.request().url());
    if (route.request().method() !== "GET") {
      await route.fulfill({ json: { error: "Test blocked unexpected write" }, status: 409 });
      return;
    }
    let value: unknown = [];
    if (url.pathname === "/api/auth/check") value = { authenticated: true };
    else if (url.pathname === "/api/company") value = { id: 1, name: "Fictional Electrical Ltd", email: "office@example.invalid", logoUrl: null };
    else if (url.pathname === "/api/email-threads/settings") value = {
      autoSend: false,
      forwardingAddress: "",
      resendConfigured: false,
      missingSettings: ["RESEND_API_KEY", "RESEND_FROM_EMAIL"],
      webhookConfigured: false,
      setupInstructions: "Add and verify the sender settings in Replit Secrets.",
    };
    else if (url.pathname === "/api/email-threads") value = [emailThread];
    else if (url.pathname === "/api/email-threads/31") value = emailThread;
    else if (url.pathname === "/api/contacts") value = [contact];
    else if (url.pathname === "/api/contacts/1") value = contact;
    else if (url.pathname === "/api/jobs") value = [job];
    else if (url.pathname === "/api/jobs/2") value = job;
    else if (url.pathname === "/api/quotes") value = [quote];
    else if (url.pathname === "/api/quotes/11") value = quote;
    else if (url.pathname === "/api/invoices") value = [invoice];
    else if (url.pathname === "/api/invoices/21") value = invoice;
    else if (url.pathname === "/api/document-delivery-attempts") value = [];
    await route.fulfill({ json: value });
  });
});

test("quote send action previews the linked customer and fails closed without email setup", async ({ page }) => {
  const writes: string[] = [];
  page.on("request", (request) => {
    if (request.url().includes("/api/") && request.method() !== "GET") writes.push(request.method());
  });
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto("/quotes");
  await page.getByTestId("button-send-quote-11").click();
  await expect(page.getByTestId("quote-email-not-configured")).toContainText("RESEND_API_KEY");
  await expect(page.getByTestId("quote-email-not-configured")).toContainText("RESEND_FROM_EMAIL");
  await expect(page.getByRole("textbox", { name: /To · linked customer/ })).toHaveValue(contact.email);
  await expect(page.getByTestId("button-prepare-send-quote")).toBeDisabled();
  expect(writes).toEqual([]);
});

test("invoice send action uses the linked customer and does not send when email is unconfigured", async ({ page }) => {
  const writes: string[] = [];
  page.on("request", (request) => {
    if (request.url().includes("/api/") && request.method() !== "GET") writes.push(request.method());
  });
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto("/invoices?invoiceId=21");
  await expect(page.getByTestId("customer-payment-not-configured")).toContainText("separate from CREWON subscription billing");
  await page.getByTestId("button-send-invoice-21").click();
  await expect(page.getByTestId("invoice-email-not-configured")).toContainText("RESEND_API_KEY");
  await expect(page.getByTestId("invoice-email-not-configured")).toContainText("RESEND_FROM_EMAIL");
  await expect(page.getByRole("textbox", { name: /To · linked customer/ })).toHaveValue(contact.email);
  await expect(page.getByTestId("button-prepare-send-invoice")).toBeDisabled();
  expect(writes).toEqual([]);
});

test("customer hub opens the exact linked job and prefilled invoice record on a phone viewport", async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto("/contacts");
  await page.getByTestId("card-contact-1").click();
  await page.getByRole("tab", { name: "Jobs & documents" }).click();
  await expect(page.getByText("Quote Q-11")).toBeVisible();
  await expect(page.getByText("Invoice · draft · £1,200.00")).toBeVisible();
  await page.getByRole("button", { name: "New Invoice" }).click();
  await expect(page).toHaveURL(/\/invoices\?contactId=1/);
  await expect(page.getByTestId("select-invoice-contact")).toHaveValue("1");
  await expect(page.getByTestId("input-invoice-client-name")).toHaveValue(contact.name);
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
});

test("customer hub preserves contactId and source address when creating a job", async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto("/contacts");
  await page.getByTestId("card-contact-1").click();
  await page.getByRole("button", { name: "New Job" }).click();
  await expect(page).toHaveURL(/\/jobs\?create=1&contactId=1/);
  await expect(page.getByTestId("select-job-contact")).toHaveValue("1");
  await expect(page.getByLabel("Customer Name")).toHaveValue(contact.name);
  await expect(page.getByLabel("Phone")).toHaveValue(contact.phone);
  await expect(page.getByLabel("Address")).toHaveValue(contact.address);
});

test("inbox reply remains a reviewed draft and cannot send without configured email", async ({ page }) => {
  const writes: string[] = [];
  page.on("request", (request) => {
    if (request.url().includes("/api/") && request.method() !== "GET") writes.push(request.method());
  });
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto("/email-inbox?thread=31");
  await expect(page.getByRole("heading", { name: "Fictional quote question" })).toBeVisible();
  await expect(page.getByTestId("reply-email-not-configured")).toContainText("RESEND_API_KEY");
  await expect(page.getByText(`Reply recipient: ${contact.email}`)).toBeVisible();
  await expect(page.getByRole("button", { name: "Email not configured" })).toBeDisabled();
  await expect(page.getByText("The deposit is shown in the attached quote.")).toBeVisible();
  expect(writes).toEqual([]);
});
