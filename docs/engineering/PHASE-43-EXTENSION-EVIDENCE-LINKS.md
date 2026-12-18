# Phase 43 — Actionable public evidence links in the Chrome extension

## Goal
Let creators investigate the public YouTube evidence behind an opportunity directly from Hookd's extension.

## Delivered
- Added canonical YouTube watch links for valid public video IDs.
- Added canonical YouTube channel links for valid YouTube channel IDs.
- Opened external destinations in a new tab with `noopener noreferrer` to prevent the opened page from controlling the extension tab.
- Omitted links when IDs are absent or malformed; evidence titles remain visible.
- Preserved workspace scoping, cached-research-only behavior, and the no-channel-required workflow.

## Boundaries
- Links are derived only from IDs already returned by Hookd's cached public research endpoint.
- No additional YouTube API requests, quota use, scraping, uploads, downloads, or media storage.
- No schema changes, paid services, hosting, deployment, trials, or billing activation.
- No new or expanded GitHub Actions triggers.

## Acceptance criteria
- Valid public video IDs produce a canonical YouTube watch link.
- Valid YouTube channel IDs produce a canonical channel link.
- Invalid or missing IDs do not produce external links.
- External links open separately with opener isolation.
- Existing extension build and required repository checks pass.
