# Phase 20 — Quota-efficient YouTube creator benchmarking

**Status:** Complete — merged into develop via PR #40  
**Merged branch:** phase19/benchmark-cache-and-research-efficiency  
**Depends on:** Phase 18 merged to develop  
**Scope:** Make public creator benchmarks cheaper to refresh and usable directly from Discover. No media storage or hosting work.

## Audit findings

The benchmark endpoint previously ran a YouTube `search.list` request for every channel in the cohort each time a user requested benchmarks. A search request costs 100 quota units. With one connected channel and up to ten discovered competitors, a single benchmark refresh could consume up to roughly 1,100 search quota units plus video-detail reads. The endpoint also checked the usage allowance before determining whether reusable research already existed.

The web Discover experience exposed competitor research and market trends but did not offer a dedicated creator-benchmark action, even though the API endpoint existed.

## Changes in this phase

1. Add a six-hour workspace-scoped benchmark cache keyed by the reporting window.
2. Check the cache before the usage-limit check and YouTube API calls.
3. Return cache hits with zero new quota units and zero additional research usage metering.
4. Preserve the original quota cost as `cachedQuotaUnits` so the dashboard can show avoided work.
5. Limit benchmark cohorts to the connected channel plus up to five discovered comparable channels.
6. Add a Creator Benchmarks card and results panel to Discover.
7. Show channel cohort size, reporting window, sample size, public views/day, public engagement rate, and cache state.
8. Keep the methodology and limitations visible; do not imply access to private competitor analytics.
9. Add automated tests for cache hits, usage allowance avoidance, cohort response shape, and unsupported reporting windows.

## Cost behavior

- A fresh cache hit issues no YouTube requests.
- A fresh cache hit does not call the usage-limit or usage-meter functions.
- Cache lifetime is six hours.
- A cold refresh is limited to six channels maximum: one connected channel and five discovered candidates.
- The cache is stored in the existing research-record JSON payload; no schema migration or new infrastructure is required.

## Privacy and data handling

- Hookd continues to store public metadata and benchmark aggregates only.
- It does not download YouTube video media, audio, frames, or thumbnail bytes.
- Public thumbnail references are not fetched into Hookd storage.
- Workspace scoping is enforced on the cache lookup.

## Acceptance criteria

- Fresh benchmark cache returns with `cacheHit: true`, `quotaUnits: 0`, and the original cost in `cachedQuotaUnits`.
- Cache hits do not invoke YouTube API calls, usage-limit checks, or usage metering.
- Cache lookup is scoped by workspace, benchmark type, reporting window, freshness, and expiry.
- Benchmark cohort is capped at six channels.
- Discover provides a working benchmark action and explains sample coverage and public-metric limitations.
- API and web builds, full tests, security checks, repository CI, and production-image validation pass.
- No hosting, deployment, trial, billing activation, video storage, or schema migration is introduced.
