import { expect, test } from "@playwright/test";

test.skip(
  process.env.HOOKD_LIVE_API_E2E !== "true",
  "Requires the disposable PostgreSQL-backed API started by Web CI.",
);

test("real browser completes database-backed MFA login and retains its refresh session after reload", async ({ page, context }) => {
  await page.goto("/");
  await page.getByLabel("Email address").fill(process.env.HOOKD_E2E_EMAIL || "");
  await page.getByLabel("Password").fill(process.env.HOOKD_E2E_PASSWORD || "");
  await page.getByRole("button", { name: "Sign in" }).click();

  await expect(page.getByRole("heading", { name: /verify it’s you/i })).toBeVisible();
  await page.getByLabel("Recovery code").fill(process.env.HOOKD_E2E_RECOVERY_CODE || "");
  await page.getByRole("button", { name: "Verify and sign in" }).click();
  await expect(page.getByRole("heading", { name: "Overview" })).toBeVisible();

  const refreshCookie = (await context.cookies()).find(cookie => cookie.name === "hookd_refresh");
  expect(refreshCookie, "the API must issue the HttpOnly refresh cookie").toBeTruthy();
  expect(refreshCookie?.httpOnly).toBe(true);
  expect(refreshCookie?.path).toBe("/api");

  await page.reload();
  await expect(page.getByRole("heading", { name: "Overview" })).toBeVisible();
  await expect(page.getByRole("button", { name: "Security" })).toBeVisible();
});
