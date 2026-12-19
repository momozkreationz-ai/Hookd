# Phase 52 — Notification worker observability

## Goal

Expose independent liveness/readiness and operational metrics for the dedicated notification outbox worker, closing the application-level observability gap identified in the Phase 8 operations review.

## Delivered

- Add a private-network worker health endpoint with separate liveness and readiness responses.
- Expose Prometheus-compatible metrics for worker polling state, last successful poll timestamp, consecutive polling errors, pending email outbox depth, oldest pending notification timestamp, terminal failures, successful deliveries, and delivery failures.
- Track successful poll timestamps and mark readiness degraded after repeated poll errors or a stale heartbeat.
- Add a Docker health check to the worker service.
- Keep the worker's runtime media-free: explicitly disable the retired upload worker and enable only notification outbox delivery.
- Add deterministic unit tests for healthy, degraded, backlog, and metric states.

## Boundaries

- The endpoint is not published to the host or public internet; it is reachable only within the private Compose network and the worker container itself.
- No monitoring vendor, alert destination, cloud resource, paid service, secret, provider credential, payment activation, schema migration, or production deployment is added.
- Metrics contain operational counts and timestamps only, not customer emails, notification bodies, access tokens, or provider payloads.
- The endpoint does not claim that off-host backups, external alert delivery, or full recovery drills are configured.

## Acceptance criteria

- API typecheck and build pass.
- Worker health tests pass.
- Production Compose configuration validates and includes the worker health check.
- Existing API, web, extension, repository, deployment, and security checks pass.
