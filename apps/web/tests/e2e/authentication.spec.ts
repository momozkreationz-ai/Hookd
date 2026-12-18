import { expect, test } from "@playwright/test";

async function mockUnauthenticated(page: import("@playwright/test").Page) {
  await page.route("**/api/auth/refresh", route =>
    route.fulfill({ status: 401, contentType: "application/json", body: JSON.stringify({ message: "No active session" }) })
  );
}

async function mockWorkspaceAfterLogin(page: import("@playwright/test").Page) {
  await page.route("**/api/auth/me", route =>
    route.fulfill({ json: { id: "user-1", email: "creator@example.com", displayName: "Creator", mfaEnabled: true } })
  );
  await page.route("**/api/workspaces", route =>
    route.fulfill({ json: [{ id: "workspace-1", name: "Creator Workspace", slug: "creator", role: "OWNER" }] })
  );
  await page.route("**/api/intelligence/workspaces/workspace-1/overview", route =>
    route.fulfill({ json: { sampleSize: 0, totalTrackedViews: 0, averageViewsPerVideo: 0, videosPublishedLast30Days: 0, topPerformers: [] } })
  );
  await page.route("**/api/dashboard/workspaces/workspace-1/saved", route =>
    route.fulfill({ json: [] })
  );
}

test("creator can sign in, reach the workspace and sign out", async ({ page }) => {
  await mockUnauthenticated(page);
  await mockWorkspaceAfterLogin(page);
  let submittedOrigin = "";
  await page.route("**/api/auth/login", async route => {
    submittedOrigin = route.request().headers().origin || "";
    await route.fulfill({ json: { accessToken: "test-access-token" } });
  });

  await page.goto("/");
  await expect(page.getByRole("heading", { name: /make your next move/i })).toBeVisible();
  await page.getByLabel("Email address").fill("creator@example.com");
  await page.getByLabel("Password").fill("Correct-Horse-Battery-42!");
  await page.getByRole("button", { name: "Sign in" }).click();

  await expect(page.getByRole("heading", { name: "Overview" })).toBeVisible();
  await expect(page.getByRole("combobox")).toHaveValue("workspace-1");
  await expect(page.getByRole("combobox").locator("option", { hasText: "Creator Workspace" })).toHaveCount(1);
  expect(submittedOrigin).toBe("http://127.0.0.1:3100");

  await page.getByRole("button", { name: "Security" }).click();
  await expect(page.getByText("Two-factor authentication is enabled for this account.")).toBeVisible();
  await page.locator("button.logout").click();
  await expect(page.getByRole("heading", { name: /make your next move/i })).toBeVisible();
});

test("privileged sign-in requires an authenticator or recovery code before workspace access", async ({ page }) => {
  await mockUnauthenticated(page);
  await mockWorkspaceAfterLogin(page);
  await page.route("**/api/auth/login", route =>
    route.fulfill({ json: { mfaRequired: true, mfaChallengeToken: "single-use-challenge" } })
  );
  let verificationPayload: unknown;
  await page.route("**/api/auth/mfa/verify", async route => {
    verificationPayload = route.request().postDataJSON();
    await route.fulfill({ json: { accessToken: "verified-access-token" } });
  });

  await page.goto("/");
  await page.getByLabel("Email address").fill("creator@example.com");
  await page.getByLabel("Password").fill("Correct-Horse-Battery-42!");
  await page.getByRole("button", { name: "Sign in" }).click();

  await expect(page.getByRole("heading", { name: /verify it’s you/i })).toBeVisible();
  await page.getByLabel("Recovery code").fill("HOOKD-RECOVERY-ONE");
  await page.getByRole("button", { name: "Verify and sign in" }).click();
  await expect(page.getByRole("heading", { name: "Overview" })).toBeVisible();
  expect(verificationPayload).toEqual({
    challengeToken: "single-use-challenge",
    recoveryCode: "HOOKD-RECOVERY-ONE",
  });
});

test("new workspace owner is stopped at mandatory authenticator setup", async ({ page }) => {
  await mockUnauthenticated(page);
  await page.route("**/api/auth/register", route =>
    route.fulfill({ json: { mfaSetupRequired: true, mfaSetupToken: "short-lived-setup-challenge" } })
  );
  await page.route("**/api/auth/mfa/setup-required", route =>
    route.fulfill({ json: { secret: "TEST-ONLY-SECRET", otpauthUrl: "otpauth://totp/Hookd:test" } })
  );
  await page.route("**/api/auth/mfa/confirm-required", route =>
    route.fulfill({ json: { accessToken: "owner-access-token", recoveryCodes: ["RECOVERY-ONE", "RECOVERY-TWO"] } })
  );
  await mockWorkspaceAfterLogin(page);

  await page.goto("/");
  await page.getByLabel("Email address").fill("new-owner@example.com");
  await page.getByLabel("Password").fill("Correct-Horse-Battery-42!");
  await page.getByRole("button", { name: "Create account" }).click();

  await expect(page.getByRole("heading", { name: /secure your workspace/i })).toBeVisible();
  await page.getByRole("button", { name: "Set up authenticator" }).click();
  await expect(page.getByText("TEST-ONLY-SECRET")).toBeVisible();
  await page.getByLabel("Six-digit authenticator code").fill("123456");
  await page.getByRole("button", { name: "Verify and continue" }).click();
  await expect(page.getByRole("heading", { name: "Security" })).toBeVisible();
  await expect(page.getByText("RECOVERY-ONE")).toBeVisible();
  await expect(page.getByText("RECOVERY-TWO")).toBeVisible();
  await expect(page.getByText("MFA is enabled. Save your recovery codes now.")).toBeVisible();
});

test("login displays a safe message when the server rejects a browser request", async ({ page }) => {
  await mockUnauthenticated(page);
  await page.route("**/api/auth/login", route =>
    route.fulfill({ status: 403, json: { message: "Untrusted request origin" } })
  );

  await page.goto("/");
  await page.getByLabel("Email address").fill("creator@example.com");
  await page.getByLabel("Password").fill("Correct-Horse-Battery-42!");
  await page.getByRole("button", { name: "Sign in" }).click();
  await expect(page.getByText("Untrusted request origin")).toBeVisible();
  await expect(page.getByRole("heading", { name: /make your next move/i })).toBeVisible();
});


test("switching workspaces loads only the selected workspace intelligence", async ({ page }) => {
  await mockUnauthenticated(page);
  await page.route("**/api/auth/login", route =>
    route.fulfill({ json: { accessToken: "test-access-token" } })
  );
  await page.route("**/api/auth/me", route =>
    route.fulfill({ json: { id: "user-1", email: "creator@example.com", displayName: "Creator", mfaEnabled: true } })
  );
  await page.route("**/api/workspaces", route =>
    route.fulfill({ json: [
      { id: "workspace-1", name: "Personal Studio", slug: "personal", role: "OWNER" },
      { id: "workspace-2", name: "Agency Studio", slug: "agency", role: "ADMIN" },
    ] })
  );
  const requestedWorkspaceIds: string[] = [];
  await page.route("**/api/intelligence/workspaces/*/overview", async route => {
    const match = route.request().url().match(/workspaces\/([^/]+)\/overview/);
    const id = match?.[1] || "";
    requestedWorkspaceIds.push(id);
    await route.fulfill({ json: {
      channel: { title: id === "workspace-1" ? "Personal channel" : "Agency channel" },
      sampleSize: 0, totalTrackedViews: 0, averageViewsPerVideo: 0, videosPublishedLast30Days: 0, topPerformers: [],
    } });
  });
  await page.route("**/api/dashboard/workspaces/*/saved", route => route.fulfill({ json: [] }));

  await page.goto("/");
  await page.getByLabel("Email address").fill("creator@example.com");
  await page.getByLabel("Password").fill("Correct-Horse-Battery-42!");
  await page.getByRole("button", { name: "Sign in" }).click();
  await expect(page.getByRole("heading", { name: "Personal channel" })).toBeVisible();

  await page.getByRole("combobox").selectOption("workspace-2");
  await expect(page.getByRole("heading", { name: "Agency channel" })).toBeVisible();
  expect(requestedWorkspaceIds).toContain("workspace-1");
  expect(requestedWorkspaceIds).toContain("workspace-2");
});

test("billing keeps paid checkout disabled and reports that payment collection is off", async ({ page }) => {
  await mockUnauthenticated(page);
  await mockWorkspaceAfterLogin(page);
  await page.route("**/api/auth/login", route =>
    route.fulfill({ json: { accessToken: "test-access-token" } })
  );
  await page.route("**/api/billing/workspaces/workspace-1", route =>
    route.fulfill({ json: {
      subscription: { status: "ACTIVE", plan: { code: "free", name: "Free" } },
      paymentCollectionEnabled: false,
      plans: [
        { code: "free", name: "Free", description: "No-cost workspace", priceMinor: "0", currency: null, interval: "MONTHLY", features: { dashboard: true }, limits: {} },
        { code: "creator", name: "Creator", description: "Individual creators", priceMinor: null, currency: null, interval: "MONTHLY", features: { dashboard: true }, limits: {} },
        { code: "agency", name: "Agency", description: "Teams", priceMinor: null, currency: null, interval: "MONTHLY", features: { dashboard: true }, limits: {} },
      ],
    } })
  );
  await page.route("**/api/billing/workspaces/workspace-1/usage", route => route.fulfill({ json: { usage: [] } }));
  await page.route("**/api/billing/workspaces/workspace-1/onboarding", route =>
    route.fulfill({ json: { steps: [], completedAt: null } })
  );
  await page.route("**/api/billing/workspaces/workspace-1/notifications", route => route.fulfill({ json: [] }));

  await page.goto("/");
  await page.getByLabel("Email address").fill("creator@example.com");
  await page.getByLabel("Password").fill("Correct-Horse-Battery-42!");
  await page.getByRole("button", { name: "Sign in" }).click();
  await page.getByRole("button", { name: "Billing" }).click();

  await expect(page.getByText("Payment collection", { exact: true })).toBeVisible();
  await expect(page.getByText("Disabled", { exact: true })).toBeVisible();
  await expect(page.getByRole("button", { name: "Coming later" })).toHaveCount(2);
  await expect(page.getByRole("button", { name: "Coming later" }).first()).toBeDisabled();
  await expect(page.getByRole("button", { name: "Current plan" })).toBeDisabled();
});


test("late dashboard responses cannot replace the newly selected workspace", async ({ page }) => {
  await mockUnauthenticated(page);
  await page.route("**/api/auth/login", route => route.fulfill({ json: { accessToken: "test-access-token" } }));
  await page.route("**/api/auth/me", route => route.fulfill({ json: { id: "user-1", email: "creator@example.com", displayName: "Creator" } }));
  await page.route("**/api/workspaces", route => route.fulfill({ json: [
    { id: "workspace-1", name: "Personal Studio", slug: "personal", role: "OWNER" },
    { id: "workspace-2", name: "Agency Studio", slug: "agency", role: "ADMIN" },
  ] }));
  let releaseFirstOverview: (() => void) | undefined;
  let signalFirstOverview: (() => void) | undefined;
  const firstOverviewStarted = new Promise<void>(resolve => { signalFirstOverview = resolve; });
  await page.route("**/api/intelligence/workspaces/*/overview", async route => {
    const id = route.request().url().match(/workspaces\\/([^/]+)\\/overview/)?.[1];
    if (id === "workspace-1") {
      signalFirstOverview?.();
      await new Promise<void>(resolve => { releaseFirstOverview = resolve; });
      await route.fulfill({ json: { channel: { title: "Stale personal channel" }, sampleSize: 0, totalTrackedViews: 0, averageViewsPerVideo: 0, videosPublishedLast30Days: 0, topPerformers: [] } });
      return;
    }
    await route.fulfill({ json: { channel: { title: "Current agency channel" }, sampleSize: 0, totalTrackedViews: 0, averageViewsPerVideo: 0, videosPublishedLast30Days: 0, topPerformers: [] } });
  });
  await page.route("**/api/intelligence/workspaces/*/readiness", route => route.fulfill({ json: { hasConnectedChannel: true, publicResearch: {}, availableBeforeConnecting: [], requiresChannelConnection: [] } }));
  await page.route("**/api/dashboard/workspaces/*/saved", route => route.fulfill({ json: [] }));
  await page.route("**/api/intelligence/workspaces/*/experiments", route => route.fulfill({ json: [] }));
  await page.route("**/api/intelligence/workspaces/*/experiments/insights", route => route.fulfill({ json: { reviewedExperiments: 0, experimentsWithMeasuredPerformance: 0, minimumSampleSize: 3, message: "", patterns: [] } }));
  await page.route("**/api/platforms/workspaces/*", route => route.fulfill({ json: [] }));
  await page.route("**/api/platforms/workspaces/*/accounts", route => route.fulfill({ json: [] }));
  await page.route("**/api/platforms/workspaces/*/media*", route => route.fulfill({ json: { items: [] } }));

  await page.goto("/");
  await page.getByLabel("Email address").fill("creator@example.com");
  await page.getByLabel("Password").fill("Correct-Horse-Battery-42!");
  await page.getByRole("button", { name: "Sign in" }).click();
  await firstOverviewStarted;
  await page.getByRole("combobox").selectOption("workspace-2");
  await expect(page.getByRole("heading", { name: "Current agency channel" })).toBeVisible();
  releaseFirstOverview?.();
  await expect(page.getByRole("heading", { name: "Current agency channel" })).toBeVisible();
  await expect(page.getByRole("heading", { name: "Stale personal channel" })).toHaveCount(0);
});
