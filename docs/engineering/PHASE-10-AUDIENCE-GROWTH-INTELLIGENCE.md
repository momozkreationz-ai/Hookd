# Phase 10 — Audience & Growth Intelligence

## Delivery status

This document separates functionality implemented in this milestone from capabilities intentionally deferred. A green build does not mean an unsupported provider feature is available.

## Implemented in this milestone

- Authenticated workspace growth summary with 7-, 30-, and 90-day windows.
- YouTube channel snapshot comparisons only when there is a baseline at or before the window start and a newer in-window observation. Missing history and stale observations remain distinct from zero change.
- Publishing activity counts for YouTube, TikTok, and Instagram using source publication timestamps in locally synced media records. These are **observed synced records**, not a guarantee that every post published by the account has been imported. The UI labels this limitation.
- Official YouTube Analytics API v2 reports for aggregated viewer age/gender percentages and views by country.
- YouTube estimated revenue using `estimatedRevenue`, daily values, and provider-selected reporting currency, only when the connection already has the required monetary permission.
- Web and Flutter Growth views with explicit loading, disconnected, permission-required, no-data, and unavailable messaging.
- Per-platform metrics remain separate. No incompatible cross-platform totals or inferred earnings are calculated.
- Workspace membership checks on new growth, audience, and earnings endpoints. Read-only workspace members may view reports but cannot manage provider connections.
- Growth summaries use active provider connections only. Existing workspace media/video endpoints preserve synced historical records after disconnect until the product's permanent-deletion path is used; they do not silently erase Phase 9 history.
- Platform capability reporting distinguishes supported, permission-required, unavailable, and not-applicable capabilities for connected integrations.
- Provider access tokens remain encrypted server-side. Live audience and earnings report payloads are not persisted.

## Provider authorization requirements

YouTube Analytics `reports.query` requires `youtube.readonly`. Audience reports also require `yt-analytics.readonly`. Estimated revenue requires `yt-analytics-monetary.readonly` plus `youtube.readonly`. Hookd's normal consent request does **not** request the optional monetary scope. The earnings endpoint returns `PERMISSION_REQUIRED` unless it is already present; it never triggers a new consent screen.

References:
- [YouTube Analytics reports.query authorization and parameters](https://developers.google.com/youtube/analytics/reference/reports/query)
- [YouTube Analytics authorization guide](https://developers.google.com/youtube/reporting/guides/authorization)

## Data integrity and privacy boundaries

- Reporting windows end on the previous UTC day.
- YouTube audience values are aggregated provider reports. YouTube may suppress demographic/geographic rows; absent rows are not interpreted as zero.
- Estimated revenue is not a finalized payout. Confirmed payout and per-video earnings are not provided by this report.
- Publishing cadence is based on locally synced records only. Partial or stale provider syncs can undercount activity; do not interpret the displayed count as a complete account-wide posting history.
- Disconnect revokes provider access. Stored historical channel/video/media records remain available as historical workspace data until permanent deletion; Growth comparisons are limited to currently active connections. This milestone does not claim permanent erasure. A dedicated user-controlled data deletion and retention policy remains required before making such a claim.
- No scraping, private endpoints, individual viewer inference, paid infrastructure, schema migration, billing activation, or production deployment is included.

## Explicitly deferred — not acceptance criteria for this delivery

- TikTok and Instagram private analytics, audience demographics, retention, and earnings. Current connections provide profile and owned-media synchronization only.
- Returning/new viewer segmentation, watch time, audience retention, and other provider metrics not yet wired to an authorized report.
- Cross-platform follower/subscriber time-series comparisons and engagement comparisons. YouTube channel snapshots are available; TikTok/Instagram account-level historical audience snapshots are not.
- Dedicated visual time-series charts. Current views provide accessible text/list summaries and daily revenue rows; these are not represented as charts.
- Content velocity/outlier confidence scoring as a new Phase 10 feature. Existing video outlier signals are part of the earlier intelligence surface, not a new multi-platform Growth model.
- Full data-retention automation and permanent deletion of YouTube historical records on disconnect.
- Broader provider capability reporting beyond the explicit supported/permission-required/unavailable states returned by the platform registry.

## Acceptance for the implemented scope

- Existing records and database migrations remain unchanged.
- New endpoints enforce active workspace membership and validate supported reporting windows/currencies.
- Revoked YouTube/TikTok/Instagram connections do not contribute to active Growth summaries; previously synced media remains available as historical workspace data, preserving Phase 9 behavior.
- Provider scopes are checked before calls; no monetary permission is silently requested.
- Successful provider response parsing and key unavailable/permission states have automated API tests.
- Web, extension, mobile, repository, security, and deployment workflows pass on the final PR head.
- Any deferred feature above remains clearly labelled unavailable/not implemented until a later milestone ships and is tested.

## Follow-up engineering work

1. Define and implement user-controlled deletion and retention behavior for stored provider-derived records.
2. Add complete historical account-level snapshots for TikTok and Instagram only where official APIs permit them.
3. Add accessible chart components and richer time-series comparisons after the underlying data coverage is complete.
4. Expand provider capability states and integration tests as each official API capability becomes available.
