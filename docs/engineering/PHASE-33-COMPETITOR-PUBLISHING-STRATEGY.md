# Phase 33 — Competitor Growth & Publishing Strategy Intelligence

## Scope
- Add a workspace-scoped public publishing-strategy report based on the existing, unexpired version-4 market-trend cache.
- Compare sampled video formats using duration bands (60 seconds or less; over 60 seconds; unknown duration).
- Report median age-adjusted lifetime views/day and public engagement only when at least three examples exist in a format group.
- Surface topic frequency and publishing-change observations already present in cached trend data.
- Offer cautious experiment hypotheses that creators can validate against their own channel baselines.
- Expose the report in Discover for creators with or without a connected channel.

## Endpoint
`GET /intelligence/workspaces/:workspaceId/discovery/publishing-strategy?query=`

## Guardrails
- Existing workspace membership, active workspace and creator-intelligence feature checks remain in force.
- Reads cached public market-trend records only. No new YouTube API requests, quota use, research jobs, usage metering, schema changes, paid providers, or deployment.
- The retained cache contains at most 30 videos ranked by views/day proxy. It is not a representative upload sample; cadence, upload consistency, market share and growth rates are not inferred.
- Minimum sample of three videos is required before displaying median format comparisons.
- Public views/day is an age-adjusted lifetime proxy, not live velocity. No private Studio metrics, causality, audience demand or forecasts are inferred.
