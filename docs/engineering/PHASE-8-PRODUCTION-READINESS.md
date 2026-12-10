# Phase 8 — Production Readiness and Launch

**Status:** In progress  
**Base branch:** `develop`  
**Working branch:** `feature/phase-8-production-readiness`  
**Launch mode:** Controlled beta readiness; no production deployment or paid provisioning is authorized by this phase work.

## Objective

Turn the existing Hookd application and self-hosted Docker stack into a release candidate that can be safely operated, recovered, monitored, and tested with a small invited beta cohort. This phase must distinguish engineering readiness from actually provisioning or launching infrastructure.

## Existing foundations to preserve

- Provider-neutral production Docker Compose stack for web, API, worker, PostgreSQL/pgvector, Redis, and Caddy.
- API liveness endpoint at `/api/v1/health` and database readiness endpoint at `/api/v1/health/ready`.
- Production container health checks and dependency ordering.
- Deployment validation scripts and PostgreSQL backup/restore scripts.
- CI coverage for API build, clean-database migrations, API tests, web typecheck/build, production Compose validation, container builds, repository checks, and security checks.
- Security baseline and free-tier self-hosted deployment runbook.

Phase 8 must strengthen and test these foundations rather than replace them unnecessarily.

## Workstreams

### 8.1 Security and release audit
- Review authentication/session lifecycle, authorization boundaries, workspace isolation, OAuth token protection, webhook verification, upload authorization, CORS, CSRF exposure, rate limiting, and sensitive logging.
- Audit production environment variables and fail-fast validation; ensure examples contain placeholders only.
- Review container user privileges, exposed ports, persistent volumes, image versions, and secret handling.
- Run dependency and secret scanning in CI; document findings, severity, remediation, and accepted residual risks.
- Add regression tests for any security defects found.

### 8.2 Reliability and performance
- Verify liveness/readiness semantics and graceful shutdown for API and worker processes.
- Exercise database and Redis dependency failures, worker restart/retry behavior, and queue recovery.
- Review request timeouts, rate limits, upload size limits, job concurrency, and resource ceilings.
- Add bounded operational diagnostics without exposing secrets or customer data.
- Establish measurable beta service objectives and known capacity limits.

### 8.3 End-to-end product validation
- Test the core creator journey: registration/login, workspace setup, YouTube connection, niche/creator discovery, competitor research, market intelligence, upload analysis authorization, saved results/dashboard, onboarding, notifications, and free-versus-paid entitlement behavior.
- Validate cross-workspace isolation and role permissions.
- Verify paid checkout and provider activation remain disabled until separately approved.
- Prefer deterministic fixtures and mocked external providers in CI; do not burn paid API quota or create real customer data during automated tests.

### 8.4 Backup, restore, and incident readiness
- Test PostgreSQL backup and restore against an isolated disposable database.
- Verify backup integrity, retention behavior, and documented off-host copy requirements.
- Document recovery point/recovery time targets appropriate to the beta tier.
- Add incident response, credential rotation, rollback, and data-deletion procedures.
- Never run destructive restore or production migration operations against a live environment as part of CI.

### 8.5 Deployment and observability readiness
- Validate deployment preflight, migration ordering, health checks, rollback instructions, and service restart behavior.
- Add structured logs/correlation IDs and operational health signals where absent.
- Document monitoring for uptime, API errors/latency, worker queue depth/failures, database storage, Redis memory, and backup freshness.
- Keep the self-hosted Compose target provider-neutral; Oracle remains optional and is not required to complete code-level readiness work.

### 8.6 Controlled beta and launch preparation
- Define beta entry criteria, invited-user onboarding, support/contact process, feedback capture, known limitations, and incident escalation.
- Prepare privacy, terms, acceptable-use, data-retention, and creator authorization disclosures for review before inviting external users.
- Prepare a launch checklist and rollback/communications plan.
- Do not claim a production launch until infrastructure, domain, OAuth callbacks, backups, monitoring, and real-device/browser smoke tests have been explicitly verified.

## Non-negotiable cost and deployment controls

- No Railway upgrade, Oracle provisioning, paid VM, paid database, domain purchase, paid email, paid AI/API usage, or other spend without explicit owner approval.
- Do not enable payment collection, configure live payment credentials, or activate paid subscription transitions.
- Do not deploy to production, change DNS, open firewall ports, or create cloud resources as part of unattended development.
- Use GitHub Actions, local/test containers, deterministic fixtures, and free-tier-compatible validation.
- Keep all secrets out of commits, logs, test output, and generated artifacts.

## Acceptance gates

Phase 8 is complete only when all applicable gates below have evidence attached to the phase PR:

1. Security review completed; critical/high findings fixed or explicitly blocked from release with an owner-approved mitigation.
2. API, web, extension, worker, and deployment workflows pass on the final PR head.
3. End-to-end tests cover the primary creator journey, workspace isolation, and subscription entitlements.
4. Database migrations apply to a clean database and backup/restore is verified on a disposable target.
5. Production Compose configuration and container builds pass; startup, health checks, graceful shutdown, and rollback procedures are validated without deploying production.
6. Operational runbooks cover monitoring, backup, restore, incident response, credential rotation, and data deletion.
7. Beta onboarding, support, privacy/terms review, known limitations, and launch checklist are prepared.
8. A separate explicit owner decision authorizes any actual infrastructure provisioning, production deployment, payment activation, or spending.

## Phase sequencing

- **8A — Readiness inventory and hardening:** inspect existing controls, close obvious security/reliability gaps, strengthen CI checks, and establish evidence tracking.
- **8B — End-to-end and recovery validation:** build repeatable product-flow tests and isolated backup/restore verification.
- **8C — Operations and beta preparation:** monitoring/runbooks, privacy and support readiness, beta checklist.
- **8D — Release decision:** review evidence and remaining risks. Deployment and spending remain separate explicit decisions.

## Current inventory notes

- API liveness is dependency-independent. Readiness now checks PostgreSQL and Redis, returns only sanitized dependency states, and bounds the Redis probe to two seconds. It does not expose connection strings, credentials, hostnames, or raw dependency errors.
- Worker process liveness is not yet independently exposed to an external monitor. The worker's process supervision and queue-failure signals remain part of 8A/8B follow-up.
- Production Compose currently runs Prisma migrations in the API container startup command. This needs an explicit single-run migration strategy and rollback review before real production use.
- The deployment CI validates shell syntax, Compose configuration, and image builds, but does not yet exercise backup/restore or full service startup.
- The self-hosted runbook documents local PostgreSQL dumps and off-VM copy expectations; automated off-site backup is not yet established.
- The existing CI API tests are phase-specific Node tests; broad browser-level end-to-end coverage remains to be added.

## Progress log

- 2026-12-10: Phase 7 merged to `develop` as `133fc55702b6f3895c96e048f5f0c76ab9aa00aa`.
- 2026-12-10: Phase 8 branch created from the completed `develop` head. Initial readiness inventory recorded.
- 2026-12-10: 8A hardening started. API, worker, and web production images now explicitly run as the unprivileged `node` user; API/web runtime files are owned by that user. Production API, worker, and web Compose services disable privilege escalation. Repository CI now enforces non-root runtime configuration with a regression check.
- 2026-12-10: API readiness now checks PostgreSQL and Redis; Redis probing has a two-second bound. Added tests for healthy dependencies, independent liveness, sanitized database/Redis failures, and HTTP 503 readiness behavior. Latest CI for the readiness change is running; do not treat the tests as validated until the final head's workflows pass.
