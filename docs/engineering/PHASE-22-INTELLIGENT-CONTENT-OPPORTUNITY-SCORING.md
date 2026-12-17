# Phase 22 — Intelligent YouTube Content Opportunity Scoring

## Goal

Turn Hookd's existing connected-channel topic clusters and cached public YouTube research into useful, explainable content-prioritization signals.

## Data inputs

- Connected-channel public/unlisted video titles, tags, public metrics, and timestamped metric snapshots.
- Phase 20 phrase-level market-topic aggregates from the existing six-hour market-trend cache.
- Phase 21 bounded public video examples, including titles, channel identifiers, public engagement counts, duration, and age-adjusted lifetime views/day proxies.
- Existing public competitor channel discovery records.

No new YouTube API request, paid provider, database migration, video/media download, media storage, hosting or deployment dependency is introduced.

## Score model

The opportunity score is bounded to 100 points:

| Component | Maximum | Evidence |
|---|---:|---|
| Market activity | 25 | Recent sampled public video count and distinct sampled channels for the topic |
| Observed performance | 25 | Topic-level observed snapshot-to-snapshot view velocity relative to the connected channel median; only available with at least two comparable topic observations |
| Repeat coverage | 20 | Repeated topic coverage in connected-channel videos |
| Competition headroom | 15 | Cautious sample-based context, available only when the current market sample contains the topic |
| Packaging evidence | 15 | Number and variety of matching public video title patterns |

Unavailable components are omitted from the score and from its evidence-coverage denominator. A missing topic match is not interpreted as proof of low competition. Confidence is conservative and depends on evidence coverage, connected-channel sample size, repeated topic coverage, and public examples or observed velocity.

## Product output

Each opportunity includes its score, component breakdown, evidence coverage, confidence, competition sample context, observed performance context, title-pattern summary, rationale, and up to five matching public video examples. Discover presents the evidence and limitations beside the score.

## Interpretation and safeguards

- Public publishing activity is not search volume or proof of audience demand.
- A relevance-ranked YouTube sample is not a complete market inventory.
- Low observed competition can mean the sample missed relevant creators; it is not proof of an underserved niche.
- Lifetime views/day remains an age-adjusted proxy, never live momentum.
- Public competitor CTR, impressions, retention, private revenue, and audience intent are not inferred.
- Title-pattern observations do not establish causation or guarantee performance.
- Scores are prioritization heuristics, not probabilities or forecasts.

## Acceptance criteria

- Reuse cached Phase 20/21 data without adding YouTube requests or quota cost.
- Bound all component and total scores; document weights and coverage.
- Omit unavailable evidence instead of silently treating it as zero.
- Avoid granting competition-headroom points when the topic is absent from the sampled market.
- Expose score rationale, sample sizes, competition context, packaging evidence, and limitations in Discover.
- Add regression tests for ranking evidence, public examples, sparse data, score bounds, and unavailable components.
- Keep the product YouTube-first and media-free; no hosting, deployment, trial, or billing activation.
