# Phase 28 — Creator content experiment feedback loop

**Status:** Implementation on phase-28/creator-experiment-feedback-loop  
**Base:** develop  
**Scope:** Persist creator content experiments and their manually reported outcomes using existing workspace records. No schema migration, external AI, media storage, hosting, deployment, or billing activation.

## Product intent

Turn Hookd's evidence-ranked four-week content plan into a usable learning loop. Creators can promote an idea into a tracked experiment, record whether it was published, attach its public URL, and capture a human-entered outcome note. This creates a durable record of what the creator actually tested without pretending that a recommendation score predicts views, growth, or revenue.

## Implementation

- Add workspace-scoped list, create, and update endpoints under the intelligence API.
- Store experiments as IDEA records in the existing SavedWorkspaceItem table, distinguished by a typed metadata kind. No database schema changes are needed.
- Preserve title, content pillar, format, evidence status, evidence-readiness priority, rationale, status, published URL, and creator-entered outcome note.
- Permit workspace viewers to read experiments; require editor-or-higher membership to create or update.
- Require HTTPS for published links and validate status values and field lengths.
- Keep the workflow manual and first-party: no new YouTube API requests, no paid AI, no file uploads, and no automated performance attribution.

## Acceptance criteria

- Creator content-plan ideas can be promoted into persistent workspace experiments.
- Experiments can be listed by workspace and updated through explicit publication/review states.
- The creator can record a published link and an outcome note without inventing platform metrics.
- Workspace access and editor permissions are enforced.
- Existing Saved items remain compatible and unchanged.
- API build, regression tests, web build, browser tests, security checks, and repository CI pass.
- No schema migration or paid infrastructure is introduced.
