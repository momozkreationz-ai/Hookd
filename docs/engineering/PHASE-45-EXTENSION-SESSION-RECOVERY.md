# Phase 45 — Recover the extension from expired sessions

## Goal
Make the Chrome extension recover cleanly when a protected API request discovers that the browser-session access token has expired or been revoked.

## Delivered
- Preserve the HTTP status on extension API errors so authentication failures can be distinguished from ordinary request failures.
- On a current-workspace protected request returning HTTP 401 Unauthorized, clear the browser-session extension data, reset authenticated workspace data and return the popup to its sign-in state.
- Show a clear re-authentication message instead of leaving the extension in a signed-in but unusable state.
- Apply the same recovery behavior to initial platform/media loading, creator discovery, and public opportunity research.
- Ignore stale failures from a previous workspace or session so they cannot sign out or overwrite the state of the currently active workspace.

## Acceptance criteria
- An expired or revoked token discovered during initial workspace loading clears the stale session and asks the user to sign in again.
- An expired or revoked token discovered during creator discovery clears the stale session and asks the user to sign in again.
- An expired or revoked token discovered during public opportunity research clears the stale session and asks the user to sign in again.
- Non-authentication failures retain their useful error messages and do not clear the session.
- A late 401 response from a workspace/session that is no longer active cannot clear the current session.
- Existing extension build and required repository checks pass.

## Boundaries
- No changes to API authentication contracts or token lifetime.
- No new provider requests, YouTube quota use, research jobs, or usage metering.
- No schema migrations, media storage, paid services, hosting, deployment, trials, billing activation, or new workflow triggers.
