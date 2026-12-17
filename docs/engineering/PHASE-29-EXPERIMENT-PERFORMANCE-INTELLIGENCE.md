# Phase 29 — Experiment performance intelligence

**Status:** Implementation on `phase-29/experiment-performance-intelligence`  
**Base:** `develop`  
**Scope:** Match creator-published YouTube experiment links to existing workspace video records and report timestamped public metric changes.

## Product intent

Close the feedback loop between a creator's tracked content experiment and the performance observations Hookd already has. Surface observed views, likes, and comments changes when two sufficiently separated snapshots exist. Make missing evidence explicit rather than estimating or inventing performance.

## Implementation

- Parse supported YouTube watch, short, live, embed, and youtu.be URLs; reject unrelated hosts and malformed video IDs.
- Match only public or unlisted YouTube video records already indexed in the same workspace.
- Read the latest two existing metric snapshots in one bounded database query for all tracked experiments.
- Report current public metric totals and timestamped changes only when snapshots are at least one hour apart.
- Show explicit states for unpublished, non-YouTube, unmatched, missing-snapshot, and too-close-snapshot cases.
- Do not trigger YouTube API calls, create snapshots, add schema migrations, or alter creator-entered notes.

## Measurement safeguards

- Metric changes are snapshot-to-snapshot observations, not lifetime performance or causal attribution.
- No percentage growth, forecasts, ranking, or conclusions are inferred from insufficient samples.
- Private video records are not exposed through this workspace experiment view.
- Existing workspace membership and viewer/editor permissions remain in force.

## Acceptance criteria

- A published YouTube URL matches only a video already stored in the same workspace.
- Two snapshots at least one hour apart produce transparent view/like/comment deltas and capture times.
- One snapshot or a short interval never produces an invented growth figure.
- Non-YouTube URLs and unmatched videos are clearly represented.
- API build, regression tests, web typecheck/build/browser tests, security checks, and repository CI pass.
- No additional provider quota, schema migration, paid AI, hosting, deployment, trial, or billing activation.
