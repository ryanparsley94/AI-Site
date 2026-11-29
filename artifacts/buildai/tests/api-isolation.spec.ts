import { test, expect } from "@playwright/test";

test("browser API requests reach only the declared disposable preflight API", async ({ page }) => {
  const expectedOrigin = process.env.CREWON_TEST_WEB_ORIGIN;
  const expectedDatabase = process.env.CREWON_EXPECTED_DATABASE;
  const expectedHost = process.env.CREWON_EXPECTED_DATABASE_HOST;
  const expectedUsername = process.env.CREWON_EXPECTED_DATABASE_USER;
  const expectedPort = process.env.CREWON_EXPECTED_DATABASE_PORT;
  if (!expectedOrigin || !expectedDatabase || !expectedHost || !expectedUsername || !expectedPort) {
    throw new Error("Isolation test environment is incomplete.");
  }
  const unexpectedOrigins: string[] = [];
  page.on("request", request => {
    if (new URL(request.url()).origin !== expectedOrigin) unexpectedOrigins.push(request.url());
  });
  const response = await page.goto("/api/__test/database-identity");
  expect(response?.ok()).toBe(true);
  const payload = await response!.json();
  expect(payload.marker).toBe("crewon-disposable-preflight");
  expect(payload.identity.database).toBe(expectedDatabase);
  expect(payload.identity.username).toBe(expectedUsername);
  expect(payload.identity.host).toBe(expectedHost);
  expect(payload.identity.port).toBe(Number(expectedPort));
  expect(unexpectedOrigins).toEqual([]);
});
