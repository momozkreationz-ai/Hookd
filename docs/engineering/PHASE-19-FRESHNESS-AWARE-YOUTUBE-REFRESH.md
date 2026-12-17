# Phase 19 — Freshness-aware YouTube video refresh

**Status:** Complete — merged into develop via PR #39  
**Target branch:** phase19/freshness-aware-youtube-refresh  
**Depends on:** Phase 17 incremental sync merged to develop

## Why this phase exists

Phase 17 stopped historical playlist rescans and capped the number of video details fetched per run. However, a manual sync could still fetch the same 50 recent known videos every time, even when they had just been refreshed. This creates avoidable API calls for creators who sync frequently.

## Implemented policy

- Newly discovered uploads are fetched immediately.
- For existing known videos, inspect at most the remaining slots in the 50-video refresh budget after accounting for new uploads.
- Refresh a known video only if it has no prior successful sync timestamp or its last successful sync is at least 24 hours old.
- Skip records refreshed within the last 24 hours.
- Continue snapshot deduplication: even stale videos do not create a new snapshot when view, like, and comment counts are unchanged.
- Report videos skipped as fresh separately from videos fetched and snapshots skipped due to unchanged metrics.

## Expected quota behavior

- No new uploads and all recent known videos refreshed within 24 hours: the sync should need the channel read and one newest upload-playlist page, with no video-detail request.
- New uploads: fetch new videos immediately, while skipping fresh known videos.
- Stale known videos: refresh only the bounded stale subset.
- Initial backfill remains capped at 200 uploads.
- All quota values remain recorded per sync run; actual usage depends on the number of pages and detail batches.

## Guardrails

- Workspace and OAuth authorization remain unchanged.
- The 24-hour window applies to existing metadata/metric refreshes, not to initial discovery of new uploads.
- No historical data is deleted.
- No video media is downloaded or stored.
- No hosting, deployment, cloud trial, or billing is involved.

## Acceptance criteria

- Fresh existing videos are skipped.
- New videos are always fetched immediately.
- Stale existing videos are refreshed.
- The combined detail batch remains bounded.
- The sync response and audit event report skipped-fresh counts.
- Unchanged metrics do not create duplicate snapshots.
- API build, typecheck, full tests, and repository CI pass.
