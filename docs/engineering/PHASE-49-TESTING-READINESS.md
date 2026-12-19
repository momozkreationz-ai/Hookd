# Phase 49 — Testing-readiness hardening

## Objective

Make the existing YouTube-first Hookd codebase easier to validate before hands-on internal testing. Strengthen the extension's automated compile-time gate and document repeatable test paths for the API, web dashboard, and Chrome extension. This phase does not claim production readiness or replace real-user, real-provider, or security testing.

## Scope

1. Run the Chrome extension TypeScript type-check in Extension CI before its production build.
2. Keep the existing API and web browser test workflows as the automated baseline; document the exact commands and what each currently validates.
3. Publish a controlled manual Chrome extension smoke-test procedure that uses a test account and test workspace, verifies authentication/session recovery and workspace switching, and does not require YouTube OAuth for public-first workflows.
4. Explicitly separate mocked/disposable CI checks from real YouTube OAuth, live provider, multi-user security, and production operational validation.
5. Record known coverage gaps honestly so later Phase 49 work can close them without introducing a second test framework unnecessarily.

## Automated checks

From the repository root, with Node.js 22.15+ and pnpm 10.4.1:

```bash
pnpm install --frozen-lockfile
pnpm --filter @hookd/api prisma:generate
pnpm --filter @hookd/api prisma:validate
pnpm --filter @hookd/api typecheck
pnpm --filter @hookd/api test
pnpm --filter @hookd/web typecheck
pnpm --filter @hookd/web test:e2e
pnpm --filter @hookd/web build
pnpm --filter @hookd/extension typecheck
HOOKD_API_ORIGIN=http://localhost:3000 pnpm --filter @hookd/extension build
```

The API integration tests and browser live-API journey use disposable local test infrastructure and generated test-only credentials in CI. Do not point these tests at a production database.

## Extension manual smoke test

1. Build the extension against a trusted development API origin using the command above.
2. In Chrome, open `chrome://extensions`, enable Developer mode, choose **Load unpacked**, and select the generated extension output directory under `apps/extension/.output/`.
3. Sign in with a dedicated test account. Complete the authenticator challenge when required and verify that a workspace is selected.
4. Open public-first idea-to-niche discovery and cached public opportunity exploration without connecting a YouTube channel.
5. Switch between two workspaces available to the test account. Confirm that displayed research belongs to the selected workspace and that a delayed response from the previous workspace does not replace it.
6. Sign out, reopen the popup, and confirm protected content is unavailable until sign-in.
7. In a non-production test session only, revoke/expire the test access token and confirm a protected request returns the popup to sign-in with a clear message.
8. Close and reopen the browser session and confirm the extension does not restore an expired or invalid session.

Never use another person's account, production customer data, production credentials, or a live production workspace for these checks. Do not paste secrets into issue comments or test reports.

## Current coverage and limits

- API CI validates Prisma schema/migrations, API type-check/build, Node integration tests, and a disposable PostgreSQL backup/restore exercise.
- Web CI type-checks and builds the dashboard and runs Playwright browser journeys, including authentication/MFA, billing-disabled presentation, experiment conflict recovery, live API authentication, and workspace response isolation.
- Extension CI now type-checks and builds the extension. It does not yet run automated browser-extension interaction tests; the manual smoke test above is an interim check, not a substitute.
- Automated CI does not validate YouTube OAuth consent, actual channel data permissions, provider quota behavior against a live account, email deliverability, production monitoring, or production backup restoration.
- A dedicated real YouTube account review remains opt-in and must be performed only after the user explicitly chooses the test account and grants the required access.

## Guardrails

No new provider requests or quota use, schema migrations, media storage, paid services, hosting, deployment, trials, billing activation, secrets changes, or new workflow triggers. No credentials or personal data in source control. Preserve existing product behavior and history.

## Acceptance criteria

- Extension CI runs the extension TypeScript type-check and build on relevant pull requests.
- Existing API and web automated suites remain unchanged and continue to be the source of automated regression coverage for their current scope.
- The manual extension smoke test is repeatable and distinguishes channel-free public-first behavior from channel-dependent analytics.
- Documentation clearly identifies what has and has not been tested.
- All required pull-request checks pass before merge.
