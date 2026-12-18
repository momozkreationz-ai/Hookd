# Phase 40 — Browser regression coverage for experiment recovery

## Goal

Prove the creator experiment conflict-recovery flow works in the browser, including its failure and retry path, without requiring a connected YouTube channel or live provider calls.

## Implementation

- Add a Playwright end-to-end regression for a stale experiment save returning HTTP 409 Conflict.
- Simulate the automatic refresh failing for both experiment records and insights.
- Verify the dedicated retry action reloads both workspace-scoped resources.
- Verify unsaved creator notes remain in the editor after both failed and successful refreshes.
- Assert the rejected save mutation is sent exactly once and is never replayed by recovery.

## Safety and cost

- Use mocked API responses; no real accounts, YouTube requests, provider calls, database migrations, or external services.
- Do not add new workflow triggers or manually rerun workflows.
- No hosting, deployment, trials, or billing activation.

## Acceptance criteria

- The test reaches the experiment tracker without connecting a YouTube channel.
- A 409 save followed by failed automatic reads exposes the retry action.
- Retry requests both experiment records and insights again.
- A successful retry hides the retry action.
- Unsaved creator notes remain unchanged throughout.
- The original mutation is submitted exactly once.
