# Phase 51 — Chrome extension package and permission verification

## Objective

Add a deterministic release gate for the actual WXT-built Chrome extension. Verify the generated Manifest V3 package metadata and ensure runtime permissions and host access remain limited to the approved Hookd API origin and YouTube Studio.

## Validation

After the extension production build, run:

```bash
pnpm --filter @hookd/extension verify:package
```

The check reads `.output/chrome-mv3/manifest.json` and fails if:
- the package is not Manifest V3 or has an unexpected product identity;
- the generated permission list differs from the single approved `storage` permission;
- host permissions include anything beyond the configured Hookd API origin and `https://studio.youtube.com/*`;
- a content script is configured to match a page outside YouTube Studio.

The API origin is taken from `HOOKD_API_ORIGIN`, or defaults to `http://localhost:3000` in CI. This checks the generated package, not only the source WXT configuration.

## Guardrails and limits

No live account, YouTube OAuth, provider request, production credential, provider quota, schema migration, media storage, paid service, hosting, deployment, trial, billing activation, or permission expansion is introduced. The check does not submit the extension to the Chrome Web Store and does not replace a manual install/permission-prompt smoke test in a real Chrome profile.

## Acceptance criteria

- Extension type-check and production build pass.
- The generated package manifest passes the permission and host-access assertions.
- Existing popup Playwright tests continue to pass.
- CI fails closed if generated permissions or host matches expand unexpectedly.
