# Phase 36 — Server-side experiment lifecycle integrity

## Problem

Phase 35 prevents premature reviews in the dashboard, but direct API requests could still change a planned experiment straight to REVIEWED. Client-side controls are not a security or data-integrity boundary.

## Lifecycle rules

- PLANNED may remain PLANNED, become PUBLISHED, or become CANCELLED.
- PUBLISHED may remain PUBLISHED, become REVIEWED, or become CANCELLED.
- REVIEWED is terminal; creator notes may still be updated, but the measured publication evidence is frozen.
- CANCELLED is terminal and remains available as workspace history.
- Outcome notes may only be written after publication.
- A published link must be a well-formed HTTPS URL without embedded credentials.
- A published link may be set while transitioning to PUBLISHED and cannot be changed after review.
- Existing workspace membership and editor authorization remain mandatory for mutations.

## Evidence safeguards

- REVIEWED does not require complete metric snapshots. Missing or insufficient performance evidence remains explicit.
- No performance value is fabricated and no additional YouTube API request or snapshot is created.
- Creator notes remain separate from measured snapshot deltas and public-cache hypotheses.

## Acceptance criteria

- API rejects PLANNED → REVIEWED and PLANNED outcome notes.
- API rejects invalid lifecycle transitions, including reopening cancelled or reviewed experiments.
- API rejects malformed HTTPS URLs and evidence-link changes after review.
- API accepts PLANNED → PUBLISHED → REVIEWED.
- API accepts published reviews even when measured performance is unavailable.
- Workspace viewer restrictions and workspace scoping remain intact.
- Existing experiment performance and learning-insight tests continue to pass.

## Cost and infrastructure guardrails

No schema migration, new table, YouTube quota, new snapshots, research job, paid provider, media storage, hosting, deployment, trial, or billing activation.
