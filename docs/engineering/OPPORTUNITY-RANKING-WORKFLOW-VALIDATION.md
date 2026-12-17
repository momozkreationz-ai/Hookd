# Opportunity Ranking — Creator Workflow Validation

## Purpose

Validate Phase 22 opportunity rankings against realistic creator situations. This is a product-quality checkpoint, not a production launch.

## Automated workflow scenarios

The API regression suite exercises the following workflows with deterministic YouTube metadata and snapshot fixtures:

1. **Established creator with repeated topics:** phrase-level topics join connected-channel videos to cached public topic activity, sampled competitors, title patterns, and matching public examples.
2. **Sparse creator evidence:** a topic with only one comparable snapshot observation does not receive observed-performance points or a relative-performance ratio.
3. **No matching public market sample:** the topic is not labelled as low competition and receives no competition-headroom points; the response explains the missing public sample.
4. **Comparative prioritization:** when market, repeat-coverage, and packaging evidence are comparable, the topic with stronger measured channel snapshot performance ranks higher.
5. **Workspace and cache boundaries:** channel/video reads and both research-record reads are scoped to the requested workspace; only unexpired cached research is queried.

## Interpretation rules

- A score is a prioritization heuristic, not a probability, demand estimate, forecast, or guarantee of growth.
- Public video counts measure sampled publishing activity, not search volume.
- Competition is described only within the bounded sample. No match is not evidence that a niche is underserved.
- Lifetime views/day remains a proxy and is not substituted for observed snapshot-to-snapshot performance.
- A topic needs at least two comparable observed videos before a relative channel-performance ratio is surfaced.
- Private impressions, click-through rate, retention, audience intent, and competitor revenue are not inferred.

## Cost and data boundaries

The opportunity endpoint reads the connected channel's existing video/snapshot records and unexpired workspace research records. It does not call YouTube, trigger a refresh, consume provider quota, download media, or store video/audio/frame/thumbnail bytes. No migration, paid provider, infrastructure, hosting, deployment, trial, or billing activation is part of this validation.

## Validation status and remaining real-account check

Automated fixture scenarios validate ranking behavior and evidence safeguards. They do not prove that the recommendations are useful for every niche or that a real connected creator account has adequate research coverage. A manual product review against a real creator workspace remains a separate acceptance gate when the user chooses to connect a channel; record the workspace sample size, cache freshness, top recommendations, evidence gaps, and creator feedback without copying private credentials or exposing workspace data.

Phase 23 public-first onboarding is now being validated independently of a connected account. It must preserve the distinction between creator-brief hypotheses and observed channel evidence. Public competitor discovery and idea-to-niche classification must work without a connected channel; market trends may use discovered public competitors only. Personal channel overview, channel-relative outliers, channel topic clusters, and personalized opportunity ranking remain channel-dependent.
