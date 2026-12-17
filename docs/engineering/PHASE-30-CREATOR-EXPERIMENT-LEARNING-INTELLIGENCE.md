# Phase 30 — Creator experiment learning intelligence

**Status:** Implementation on `phase-30/creator-experiment-learning-intelligence`  
**Base:** `develop`

## Product intent

Help creators learn from reviewed publishing experiments without presenting small or incomplete samples as certainty. This phase turns the experiment tracker into a descriptive learning surface.

## Implementation

- Add an authenticated workspace endpoint at `GET /intelligence/workspaces/:workspaceId/experiments/insights`.
- Reuse existing experiment records and the Phase 29 snapshot-matching logic.
- Include reviewed experiments with available timestamped performance observations only.
- Group by existing content pillar and format.
- Require at least three measured, reviewed experiments in a group before showing a pattern.
- Normalize observed view, like, and comment deltas by elapsed snapshot hours and report the median per-hour change.
- Show sample size, creator-note coverage, included experiment titles, and limitations.
- Display patterns and evidence thresholds in the Discover experiment area.

## Measurement safeguards

- Per-hour figures describe observed snapshot changes, not lifetime growth.
- A minimum sample size is required; groups below the threshold remain unreported.
- No causal attribution, forecasts, audience-demand claims, or recommendations that overstate evidence.
- Missing metric values remain unavailable rather than being treated as zero.
- Workspace membership and existing editor/viewer permissions are preserved.

## Cost and data safeguards

- No new YouTube API requests or snapshots.
- No schema migrations or new tables.
- No paid AI, media storage, hosting, deployment, trials, or billing activation.
- Existing experiment records, creator notes, and metric snapshots remain unchanged.

## Acceptance criteria

- The endpoint is workspace-scoped and authenticated.
- Only reviewed experiments with available performance observations are included.
- Groups require at least three measured experiments sharing a pillar and format.
- Median per-hour observed changes are calculated from the actual snapshot interval.
- API tests cover the minimum sample threshold and median calculation.
- Web UI clearly explains evidence requirements and limitations.
- API CI, Web CI, Deployment CI, Repository CI, and Security Checks pass before merge.
