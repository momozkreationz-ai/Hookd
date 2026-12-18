# Phase 48 — Workspace-safe dashboard data loading

## Goal

Prevent delayed dashboard reads from a previous workspace or signed-in session from overwriting data for the currently selected workspace.

## Implementation

- Give each workspace-load effect a generation and active lifecycle guard.
- Clear previously displayed workspace data as the next workspace begins loading.
- Apply readiness, overview, saved-item, experiment, experiment-insight, platform, account, and creator-media responses only while their originating workspace load remains active.
- Ignore stale failures as well as stale successes.
- Keep the shared platform loader compatible with explicit refresh operations outside the initial workspace load.

## Acceptance criteria

- A delayed response from workspace A cannot overwrite state after switching to workspace B.
- A delayed failure from workspace A cannot replace the active workspace's error state.
- Previous workspace data is cleared while the new workspace loads.
- Existing workspace-scoped endpoints and permissions remain unchanged.

## Guardrails

No new provider requests, schema migrations, media storage, paid services, hosting, deployment, trials, billing activation, or new workflow triggers.
