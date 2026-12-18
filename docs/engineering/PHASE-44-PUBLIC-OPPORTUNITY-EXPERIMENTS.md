# Phase 44 — Promote public opportunities into creator experiments

## Goal
Let creators turn a promising cached public YouTube topic into a trackable workspace experiment without leaving the Chrome extension.

## Delivered
- Added a **Save as experiment** action to each public opportunity card.
- Reused the existing authenticated, workspace-scoped `POST /intelligence/workspaces/:workspaceId/experiments` endpoint.
- Carried the topic, research-priority score, evidence coverage, sampled video/channel counts, and the evidence explanation into the saved experiment.
- Marked the evidence source as `CACHED_PUBLIC_RESEARCH` and used a research-led topic-test format.
- Prevented repeat saves for the same topic within the current extension session.
- Cleared the local saved-state indicator on sign-out and workspace changes.
- Disabled creation for viewer-only workspace members and explained that editor access is required.

## Data and safety boundaries
- Reuses existing creator experiment records and API validation; no schema migration.
- Does not trigger new YouTube requests, quota use, research jobs, or usage metering.
- Does not store or download video/media files.
- Does not label public publishing activity as search demand, validated audience need, or predicted performance.
- No paid services, hosting, deployment, trials, billing activation, or new GitHub Actions triggers.

## Acceptance criteria
- An editor can save a cached public opportunity into the selected workspace's experiment tracker.
- The saved experiment retains the topic and bounded evidence context.
- Viewer-only members cannot create experiments from the extension.
- A successful save is visibly acknowledged and cannot be repeated for that topic during the current extension session.
- Switching workspaces or signing out clears extension-local saved indicators.
- Existing API permissions and lifecycle rules remain authoritative.
