# Phase 47 — Serialized Chrome extension session storage

## Goal

Prevent asynchronous browser-session storage writes and clears from completing out of order during workspace changes, sign-in, sign-out, and expired-session recovery.

## Implementation

- Add a single in-popup mutation queue for Chrome session-storage writes and clears.
- Route authenticated-session persistence, workspace selection persistence, sign-out cleanup, and HTTP 401 cleanup through the queue.
- Keep local sign-out effective even when browser storage is unavailable.
- Explain when session persistence or workspace preference persistence fails.
- Preserve the existing session format, authentication API, workspace authorization, and restore validation.

## Acceptance criteria

- Storage mutations execute in the order they are requested.
- A queued sign-out or expired-session clear cannot be overtaken by an earlier pending workspace/session write.
- Storage failures do not leave the popup locally authenticated after sign-out or expired-session recovery.
- Session persistence failure is visible without discarding a successful in-memory sign-in.
- Existing workspace scoping and stale-request protections remain unchanged.

## Guardrails

No authentication contract or token-lifetime changes, provider requests, YouTube quota, research jobs, schema migrations, media storage, paid services, hosting, deployment, trials, billing activation, or new workflow triggers.
