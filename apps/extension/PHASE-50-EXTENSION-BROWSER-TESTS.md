# Phase 50 — Chrome extension browser regression tests

## Objective

Add automated browser-level regression coverage for the built extension popup using the repository's existing Playwright version and conventions. Keep tests isolated from real accounts, live provider calls, and production data.

## Coverage

- Initial popup and sign-in form render.
- Successful mocked sign-in and workspace selection.
- Workspace switching and sign-out UI behavior.
- Expired restored session recovery to sign-in.

The tests run against the actual WXT-built popup document. Chrome session storage is stubbed in the test page and API responses are intercepted; no real credentials or provider requests are used.

## Commands

From the repository root:

```bash
pnpm install --frozen-lockfile
pnpm --filter @hookd/extension typecheck
pnpm --filter @hookd/extension build
pnpm --filter @hookd/extension exec playwright install chromium
pnpm --filter @hookd/extension test:e2e
```

## CI

Extension CI type-checks and builds the extension, installs Chromium, and runs the popup browser regression suite. The existing repository, API, web, and security checks remain unchanged.

## Limits

These tests validate popup rendering and client-side session/workspace behavior against mocked browser storage and API responses. They do not validate Chrome Web Store packaging, real extension permission prompts, real YouTube OAuth, live provider behavior, multi-user authorization, or production operations. The manual smoke-test procedure from Phase 49 remains required before release candidate sign-off.

## Guardrails

No new provider calls or quota use, schema migrations, media storage, paid services, hosting, deployment, trials, billing activation, or production credentials. Reuse the existing Playwright dependency version; do not add a second browser-test framework.

## Acceptance criteria

- The built popup is exercised by Playwright in CI.
- Sign-in rendering, successful mocked session establishment, workspace switching, sign-out, and expired-session recovery are covered.
- Tests are deterministic and use only local/mock state.
- Extension type-check, build, and browser tests pass before merge.
