# Phase 20 — Phrase-aware YouTube topic and opportunity intelligence

**Status:** Implementation in progress  
**Target branch:** phase20/phrase-aware-youtube-topic-intelligence  
**Depends on:** Phase 19 merged to develop  
**Scope:** Improve the quality of YouTube topic discovery and content-opportunity research using existing metadata and cached public samples. No video storage or infrastructure additions.

## Audit findings

The existing channel topic and opportunity services extracted individual words only. Phrases such as “small business”, “video editing”, and “personal finance” were split into unrelated tokens, weakening topic matching and competitor relevance. Market trends also used single-word title tokens only.

The opportunity score combined a channel performance heuristic with repeated coverage and competitor metadata, but did not show which score components were unavailable. It could not join topic opportunities to the existing market-trend sample.

## Changes in this phase

1. Extract individual keywords and adjacent two-word phrases from channel titles and tags.
2. Apply the same phrase extraction to sampled public YouTube video titles in market-trend research.
3. Version the market-trend payload to version 3 so old unigram-only cache entries are refreshed rather than returned.
4. Show phrase/keyword type, video count, average views, example titles, and evidence basis in channel topic clusters.
5. Join phrase opportunities to the most recent cached competitor and market-trend research.
6. Keep lifetime views/day proxies separate from observed snapshot-to-snapshot velocity.
7. Score observed performance only when a topic has at least two observed-velocity samples and a positive channel baseline.
8. Omit unavailable competitor, market-trend, and performance components instead of silently treating missing evidence as zero.
9. Return evidence coverage percentage, component scores, confidence, freshness, and explicit limitations.
10. Route Emerging Trends to the six-hour cached public market-trend endpoint and render trend samples in Discover.
11. Add tests for phrase extraction, topic evidence separation, market/competitor joins, and missing-demand limitations.

## Scoring and evidence rules

- Topic clusters include unigrams and adjacent two-word phrases; the extractor does not invent non-adjacent combinations.
- Observed snapshot velocity is used only when a video has comparable timestamped snapshots.
- Lifetime views/day remains a display-only proxy and is not mixed with observed velocity.
- Missing score components are omitted. Evidence coverage reports the portion of the 100-point model that could be assessed.
- Competitor title/description overlap is weak public evidence, not a verified market gap.
- Market trend evidence is sampled public publishing activity across equal-length windows.
- The YouTube Data API does not provide search-volume estimates in this workflow. Hookd must not label title frequency as search demand.

## Cost and privacy

- Reuse the six-hour market-trend cache; no additional API provider or paid model is introduced.
- No video, audio, frame, or thumbnail bytes are downloaded or stored.
- Uses existing public metadata and research records; no database migration or new infrastructure.

## Acceptance criteria

- “Video editing” and “small business” can appear as phrase topics, not only separate unigrams.
- Market trend records expose topicType and phrase-level signals.
- Old cache version 2 is not served as current version 3 phrase data.
- Opportunity results expose observed velocity sample size, separate lifetime proxy, evidence components, evidence coverage, confidence, and limitations.
- Unavailable evidence does not masquerade as zero competitor coverage or zero observed performance.
- Discover displays channel topic clusters, phrase-based market trends, and evidence-qualified opportunities.
- API and web builds, full tests, security checks, repository CI, and production-image validation pass.
- No media storage, new paid provider, hosting, deployment, trial, or billing activation is introduced.
