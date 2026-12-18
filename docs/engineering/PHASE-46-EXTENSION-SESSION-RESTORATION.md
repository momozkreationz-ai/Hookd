# Phase 46 — Race-safe browser-session restoration

## Goal
Prevent asynchronous browser-session restoration from overriding a newer sign-in or restoring an invalid workspace selection.

## Delivered
- Guard the initial browser session storage read with a lifecycle generation and effect-active flag.
- Invalidate pending restoration as soon as sign-in or multi-factor authentication verification begins, and when signing out or recovering from an expired session.
- Ignore a storage read that resolves after the popup lifecycle has moved on.
- Restore only sessions with a non-empty workspace list.
- Reuse the saved workspace only when it belongs to the restored session; otherwise select the session's first available workspace.
- Surface a recoverable message if browser-session storage cannot be read.

## Acceptance criteria
- A delayed storage read cannot replace a newly authenticated session.
- A delayed storage read cannot restore a session after sign-out or session-expiry recovery.
- An invalid or missing saved workspace selection falls back to a workspace returned by the restored session.
- Missing or malformed stored sessions do not put the extension into an authenticated state.
- Storage read failures leave the user able to sign in.
- Existing extension build and required repository checks pass.

## Boundaries
- No changes to API authentication contracts, token lifetime, or server-side session behavior.
- No additional provider requests, YouTube quota use, research jobs, or usage metering.
- No schema migrations, media storage, paid services, hosting, deployment, trials, billing activation, or new workflow triggers.
