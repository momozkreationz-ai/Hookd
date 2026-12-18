import { expect, test } from "@playwright/test";

test("experiment conflict recovery preserves notes, retries both reads and never repeats the rejected save", async ({ page }) => {
  await page.route("**/api/auth/refresh", route =>
    route.fulfill({ status: 401, json: { message: "No active session" } })
  );
  await page.route("**/api/auth/login", route =>
    route.fulfill({ json: { accessToken: "test-access-token" } })
  );
  await page.route("**/api/auth/me", route =>
    route.fulfill({ json: { id: "user-1", email: "creator@example.com", displayName: "Creator", mfaEnabled: true } })
  );
  await page.route("**/api/workspaces", route =>
    route.fulfill({ json: [{ id: "workspace-1", name: "Creator Workspace", slug: "creator", role: "OWNER" }] })
  );
  await page.route("**/api/intelligence/workspaces/workspace-1/readiness", route =>
    route.fulfill({ json: { hasConnectedChannel: false, publicResearch: { competitorResearchAvailable: false, marketTrendResearchAvailable: false } } })
  );
  await page.route("**/api/intelligence/workspaces/workspace-1/overview", route =>
    route.fulfill({ json: { sampleSize: 0, totalTrackedViews: 0, averageViewsPerVideo: 0, videosPublishedLast30Days: 0, topPerformers: [] } })
  );
  await page.route("**/api/dashboard/workspaces/workspace-1/saved", route =>
    route.fulfill({ json: [] })
  );
  await page.route("**/api/platforms/workspaces/workspace-1", route => route.fulfill({ json: [] }));
  await page.route("**/api/platforms/workspaces/workspace-1/accounts", route => route.fulfill({ json: [] }));
  await page.route("**/api/platforms/workspaces/workspace-1/media?limit=30", route => route.fulfill({ json: { items: [] } }));

  await page.route("**/api/intelligence/workspaces/workspace-1/discovery/ideas", route =>
    route.fulfill({ json: { contentPlan: { planningHorizonWeeks: 4, ideas: [] } } })
  );

  const experiment = {
    id: "experiment-1",
    title: "Beginner camera settings explained",
    updatedAt: "2026-12-18T00:00:00.000Z",
    metadata: {
      pillar: "Photography basics",
      format: "Tutorial",
      evidenceStatus: "public_market_sample",
      status: "PUBLISHED",
      outcomeNote: "",
      publishedUrl: "https://youtu.be/abcdefghijk",
      experimentPriority: 60,
    },
    performance: { status: "NOT_YOUTUBE_LINK" },
  };
  let mutationAttempted = false;
  let recoveryExperimentReads = 0;
  let recoveryInsightReads = 0;
  let rejectedMutationCount = 0;

  await page.route("**/api/intelligence/workspaces/workspace-1/experiments", async route => {
    if (route.request().method() !== "GET") return route.continue();
    if (!mutationAttempted) return route.fulfill({ json: [experiment] });
    recoveryExperimentReads += 1;
    if (recoveryExperimentReads === 1) {
      return route.fulfill({ status: 503, json: { message: "Temporary refresh failure" } });
    }
    return route.fulfill({ json: [{ ...experiment, updatedAt: "2026-12-18T00:02:00.000Z" }] });
  });
  await page.route("**/api/intelligence/workspaces/workspace-1/experiments/insights", async route => {
    if (!mutationAttempted) {
      return route.fulfill({ json: { patterns: [], experimentsWithMeasuredPerformance: 0, reviewedExperiments: 0, minimumSampleSize: 3, message: "Not enough reviewed experiments." } });
    }
    recoveryInsightReads += 1;
    if (recoveryInsightReads === 1) {
      return route.fulfill({ status: 503, json: { message: "Temporary insights failure" } });
    }
    return route.fulfill({ json: { patterns: [], experimentsWithMeasuredPerformance: 0, reviewedExperiments: 0, minimumSampleSize: 3, message: "Not enough reviewed experiments." } });
  });
  await page.route("**/api/intelligence/workspaces/workspace-1/experiments/experiment-1", async route => {
    if (route.request().method() === "POST") {
      rejectedMutationCount += 1;
      mutationAttempted = true;
      return route.fulfill({ status: 409, json: { message: "This experiment changed since it was loaded." } });
    }
    return route.continue();
  });

  await page.goto("/");
  await page.getByLabel("Email address").fill("creator@example.com");
  await page.getByLabel("Password").fill("Correct-Horse-Battery-42!");
  await page.getByRole("button", { name: "Sign in" }).click();
  await expect(page.getByRole("heading", { name: "Overview" })).toBeVisible();

  await page.getByRole("button", { name: /^⌕ Discover$/ }).click();
  await page.locator(".feature-card").filter({ hasText: "Idea-to-niche discovery" })
    .getByRole("button", { name: /Run research/ }).click();
  const note = page.getByPlaceholder("What happened? What did you learn?");
  await expect(note).toBeVisible();
  await note.fill("The audience asked for a follow-up tutorial.");
  await page.getByRole("button", { name: "Save review" }).click();

  await expect(page.getByText(/latest tracker could not be loaded/i)).toBeVisible();
  await expect(page.getByRole("button", { name: "Retry tracker refresh" })).toBeVisible();
  await expect(note).toHaveValue("The audience asked for a follow-up tutorial.");
  expect(rejectedMutationCount).toBe(1);

  await page.getByRole("button", { name: "Retry tracker refresh" }).click();
  await expect(page.getByText(/Latest experiment records and insights loaded/i)).toBeVisible();
  await expect(page.getByRole("button", { name: "Retry tracker refresh" })).toHaveCount(0);
  await expect(note).toHaveValue("The audience asked for a follow-up tutorial.");
  expect(recoveryExperimentReads).toBe(2);
  expect(recoveryInsightReads).toBe(2);
  expect(rejectedMutationCount).toBe(1);
});
