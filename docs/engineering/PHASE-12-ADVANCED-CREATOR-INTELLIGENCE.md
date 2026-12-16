# Phase 12 — Advanced Creator Intelligence

## Objective
Turn existing creator briefs and previously collected workspace research into a transparent, evidence-qualified intelligence report. This extends Phase 11's shared API contract and does not create a second recommendation engine in any client.

## Workstream 1: Brief-aware comparable creators
- Re-rank already-discovered public YouTube channel candidates against the creator's current brief and primary/adjacent niche labels.
- Explain matched terms and preserve the distinction between a public search candidate and a verified competitor.
- Never infer private audience, revenue, or demographic data.

## Workstream 2: Topic signals and content experiments
- Cross-reference existing public market-topic signals against the creator brief.
- Preserve the sampled publishing-change status and sample counts.
- Translate relevant signals into small, testable content experiments, not demand forecasts or growth promises.

## Workstream 3: Benchmark context
- Summarize the connected channel and comparable public cohort.
- Show a relative index only when a connected-channel sample and at least three comparable channels are available.
- Label public lifetime-views-per-day as a rough proxy; never present it as observed historical velocity.

## Workstream 4: Evidence gaps and safe operation
- Identify missing competitor, market-trend, and benchmark research.
- Support first-time creators without a connected channel or prior market research.
- Read only unexpired research belonging to the active workspace.
- Reuse previously collected research; this report does not trigger additional YouTube or AI provider calls.
- Keep deterministic analysis as the default and avoid schema migrations.

## Validation
- Unit tests cover relevant/irrelevant candidate matching, topic relevance, sample-size thresholds, first-time creators, and missing evidence.
- API, web, extension, mobile, repository, security, and deployment workflows must pass on the final pull-request head before merge.
- Production deployment, paid infrastructure, provider spend, and billing changes remain out of scope without explicit approval.
