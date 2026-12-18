# Phase 41 — Correctly scoped creator experiment listing

## Problem
The tracker previously fetched the newest 100 workspace IDEA records and filtered for creator experiments in application memory. A workspace with more than 100 newer ordinary saved ideas could therefore hide older experiments from both the tracker and its derived learning insights.

## Implementation
- Apply the `CREATOR_CONTENT_EXPERIMENT` JSON metadata discriminator in the Prisma query.
- Keep the existing workspace and IDEA filters, newest-first ordering, 100-experiment bound, and response shape.
- Add a regression with 120 newer ordinary saved ideas and one older experiment.

## Safety and compatibility
- No schema or migration changes.
- No provider calls, YouTube quota, paid services, storage, hosting, deployment, trials, or billing activation.
- Existing saved ideas and experiments are preserved.
- No new GitHub Actions triggers.

## Acceptance criteria
- Ordinary saved ideas do not consume the experiment listing limit.
- The older experiment remains visible even when more than 100 newer ordinary saved ideas exist.
- Existing experiment lifecycle, permissions, and performance behavior remain unchanged.
