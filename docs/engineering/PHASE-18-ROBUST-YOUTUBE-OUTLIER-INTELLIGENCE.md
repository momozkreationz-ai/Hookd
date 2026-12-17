# Phase 18 — Robust YouTube outlier intelligence

**Status:** Implementation in progress  
**Target branch:** phase18/robust-youtube-outlier-intelligence  
**Depends on:** Phase 17 merged to develop  
**Scope:** Better evidence quality for within-channel video performance. No video downloads or media storage.

## Audit findings

The existing intelligence service already exposed an outliers endpoint and a Discover card, but its baseline mixed two different measurements:

- Videos with two snapshots used observed view-count change divided by the elapsed time between snapshots.
- Videos with only one snapshot used lifetime views divided by video age.

Those values are not equivalent. Mixing them in one median could distort the channel baseline and label a video an outlier because of its age rather than a measured change in performance.

The old implementation also allowed a single video to be compared against a tiny cohort and used only a simple ratio threshold. Confidence was inferred from the total number of videos, not the number of videos with comparable observations.

## Changes in this phase

1. Keep lifetime views/day as a display-only proxy for videos with one snapshot.
2. Calculate observed velocity only from two timestamped snapshots separated by at least one hour.
3. Exclude proxy-only and insufficient-interval videos from the outlier baseline.
4. Use the median observed daily view velocity as the channel baseline.
5. Use median absolute deviation to calculate a robust deviation score.
6. Require at least five comparable videos before classifying outliers.
7. Classify above-baseline, outlier, and strong-outlier videos separately.
8. Return sample size, confidence, measurement basis, baseline, proxy counts, and limitations.
9. Improve the Discover experience with a dedicated outlier result panel and thumbnail references.

## Scoring interpretation

- Outlier ratio = video observed daily view velocity / channel median observed daily view velocity.
- Robust deviation uses the median absolute deviation (MAD), with a scale floor to avoid division by zero when many videos have identical velocities.
- An outlier requires at least 2× the median and a robust deviation score of at least 2.
- A strong outlier requires at least 3× the median and a robust deviation score of at least 3.
- An above-baseline video can be 1.5× or more but does not qualify for the outlier list until it meets the stronger thresholds.

These are screening rules, not forecasts or causal claims. They compare videos only within the same connected YouTube channel.

## Data quality and privacy

- Videos with one snapshot retain a lifetime views/day proxy for context but are never included in the outlier baseline.
- Videos with two snapshots less than one hour apart are excluded from observed velocity.
- At least five comparable videos are required; fewer than five returns INSUFFICIENT_DATA.
- Confidence is based on the comparable sample size, not total channel video count.
- Hookd continues to use stored provider metadata and metric snapshots. It does not download videos, thumbnails, audio, or frames. Thumbnail URLs are loaded as external references by the client.

## Acceptance criteria

- A large lifetime views/day proxy cannot distort the observed velocity baseline.
- A small sample cannot produce a confident outlier classification.
- Snapshot intervals shorter than one hour are excluded.
- Outlier ratio and robust deviation are returned with measurement basis and sample confidence.
- Dashboard shows the baseline, sample size, confidence, outlier thumbnails and explanations.
- Existing overview, topics, opportunities, and discovery functionality remains intact.
- API and web builds, full tests, security checks, and repository CI pass.
