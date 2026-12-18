# Phase 38 — Creator experiment conflict recovery

## Goal

Make concurrent experiment edits understandable and recoverable in the dashboard without silently overwriting another workspace member's changes.

## Implementation

- Preserve HTTP response status in a typed web API error.
- Detect HTTP 409 Conflict responses from experiment mutations.
- Reload the current experiment tracker and descriptive insights after a conflict.
- Do not automatically retry the rejected mutation.
- Preserve the user's unsaved outcome-note draft while the latest server state is loaded.
- Explain that the latest status must be reviewed before the user attempts another save.

## Safety and compatibility

- Server-side version checks and conditional database writes remain authoritative.
- Existing workspace permissions and experiment lifecycle transitions remain unchanged.
- Existing API error messages and authentication behavior remain intact.
- No schema migrations, new YouTube requests or snapshots, paid providers, media storage, hosting, deployment, trials, or billing activation.

## Acceptance criteria

- Non-success API responses expose their HTTP status to callers.
- A 409 response refreshes experiment records and insights.
- The rejected save is never automatically retried.
- Unsaved note text remains in the editor after a conflict refresh.
- The user receives clear guidance to review the latest experiment state before saving again.
