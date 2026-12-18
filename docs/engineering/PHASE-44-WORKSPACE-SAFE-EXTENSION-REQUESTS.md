# Phase 44 — Workspace-safe asynchronous extension research

## Goal
Ensure research responses remain isolated to the workspace and authenticated session that initiated them, even when the user changes workspace or signs out while a request is in flight.

## Delivered
- Scope creator-strategy and public-opportunity requests to the active access-token/workspace pair.
- Ignore stale successful responses so results from a previous workspace cannot repopulate the current view.
- Ignore stale error responses so an old request cannot overwrite the current workspace's status message.
- Only let the active request release the loading state.
- Reset the loading state on workspace change and sign-out.

## Boundaries
- Existing authenticated, workspace-scoped API endpoints are unchanged.
- No additional YouTube requests, research jobs, quota use, or usage-metered work.
- No schema changes, media storage, paid services, hosting, deployment, trials, or billing activation.
- No new GitHub Actions triggers.

## Acceptance criteria
- A creator-strategy response from a previous workspace is ignored after switching workspaces.
- A public-opportunity response from a previous workspace is ignored after switching workspaces.
- Errors from stale requests do not replace the active workspace's status message.
- The loading state is reset when switching workspaces or signing out.
- Existing extension build and required repository checks pass.
