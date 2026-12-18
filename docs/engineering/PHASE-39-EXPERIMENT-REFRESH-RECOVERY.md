# Phase 39 — Recoverable experiment refresh failures

## Goal

Let creators recover from a failed conflict refresh without reloading the entire dashboard or losing unsaved outcome notes.

## Implementation

- Track when a conflict refresh fails.
- Show a dedicated retry action in the experiment tracker only when recovery is needed.
- Retry loading experiment records and descriptive insights from existing workspace-scoped endpoints.
- Preserve unsaved note editor state throughout the retry.
- Never repeat the rejected experiment mutation.
- Clear the retry action after a successful refresh and provide clear feedback.

## Safety and compatibility

- Existing workspace authentication, permissions, server-side version checks, and conditional writes remain authoritative.
- No schema migrations, additional YouTube requests or snapshots, paid providers, media storage, hosting, deployment, trials, or billing activation.

## Acceptance criteria

- A failed HTTP 409 recovery refresh exposes a retry action.
- Retrying refreshes both experiment records and insights.
- A successful retry clears the recovery-required state.
- A failed retry keeps the action available and explains the failure.
- Unsaved creator notes remain in the editor.
- The original rejected mutation is never retried.
