# Phase 37 — Conflict-safe creator experiment updates

## Goal

Prevent a stale dashboard edit from silently replacing a newer experiment state or creator note when multiple workspace members are working at the same time.

## Implementation

- Return and use the existing `updatedAt` record version from the experiment API.
- The dashboard includes the version it last loaded with every experiment mutation.
- Validate the optional `expectedUpdatedAt` request field as an ISO date-time.
- Reject a stale client version with HTTP 409 Conflict and instruct the user to refresh.
- Apply updates with a conditional database `updateMany` matching the record ID, workspace, item type, and previously-read `updatedAt` value.
- Reject a zero-row conditional update as a concurrent-save conflict.
- Re-read the saved record after a successful conditional update.
- Keep the version field optional for compatibility with existing API clients; database-level conditional updates still prevent two overlapping server writes from both succeeding.

## Safety and compatibility

- Existing workspace membership and editor checks remain in force.
- Existing lifecycle transitions, HTTPS link validation, notes, and performance snapshots are unchanged.
- No schema migration is required; the existing `updatedAt` column is used.
- No new YouTube requests, snapshots, paid providers, media storage, hosting, deployment, trials, or billing activation.

## Acceptance criteria

- A dashboard save based on an outdated record version returns HTTP 409.
- A concurrent update that loses the conditional database write returns HTTP 409.
- A successful update returns the current saved record and updated version.
- Existing experiment lifecycle and performance tests continue to pass.
