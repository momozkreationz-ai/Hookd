# Phase 32 — Competitor Content-Gap Analysis

## Goal
Compare topics in Hookd's existing public YouTube market sample and surface evidence-backed research leads where publishing activity exists but sampled creator coverage is limited.

## Implementation
- Adds a workspace-scoped `GET /intelligence/workspaces/:workspaceId/discovery/content-gaps` endpoint.
- Reuses the latest unexpired `COMPETITORS` and version-4 `MARKET_TRENDS` research records.
- Shows topic-level sampled videos, creators, publishing activity, sampled channel coverage and transparent research-priority signals.
- Adds a dedicated Competitor Content Gaps view to Discover.

## Constraints
- No connected channel required.
- No YouTube API requests, quota usage, new research jobs, usage metering, schema migrations, paid providers, media downloads, deployment or billing changes.
- Workspace membership, active-workspace and existing creator-intelligence feature checks remain enforced.
- Limited sample coverage is explicitly not presented as proof of low competition, an underserved niche or audience demand.
- Public views/day remains an age-adjusted lifetime proxy, not live momentum.

## Acceptance
- Cache-only endpoint returns honest empty states when no usable research exists.
- Results include the evidence and sample coverage behind each signal.
- Tests cover limited and broad sample coverage, evidence examples, and no metering.
