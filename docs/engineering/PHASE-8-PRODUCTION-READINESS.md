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

### 8.1 Security and release audit — highest-priority release gate
- Treat account takeover prevention, session safety, and connected-account protection as launch-blocking security requirements.
- Review authentication/session lifecycle, authorization boundaries, workspace isolation, OAuth token protection, webhook verification, upload authorization, CORS, CSRF exposure, rate limiting, and sensitive logging.
- Require trusted-origin validation on browser endpoints that create, rotate, or revoke authentication cookies; test login-CSRF and cross-site session-refresh/logout attempts.
- Apply stricter rate limits to login, registration, email verification, and password-reset endpoints; assess distributed credential-stuffing protections.
- Assess MFA/passkey support, especially for workspace owners and administrators, before open public signup.
- Define and test how logout, password changes, account recovery, and administrator actions revoke active sessions and already-issued access tokens.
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

1. Security review completed; critical/high findings fixed or explicitly blocked from release with an owner-approved mitigation. The production dependency audit must report no unresolved advisories at the configured threshold.
   - Authentication hardening added on the Phase 8 branch: trusted-origin checks for register/login/refresh/logout; targeted throttles for login, registration, email verification, and password recovery; regression tests for trusted, untrusted, malformed, and absent Origin headers.
   - Access JWTs now carry a server-side session ID, and the authentication guard verifies that the session is still active on every authenticated request. This makes logout and password-reset revocation invalidate existing access tokens immediately rather than waiting for their 15-minute expiry.
   - YouTube OAuth callback now rechecks that the initiating user still has an active, authorized workspace membership immediately before credentials are persisted, preventing a stale OAuth state from bypassing a member removal.
   - Existing controls observed in code review: Argon2id password hashing; hashed refresh/auth tokens at rest; refresh-token rotation; password-reset revocation of refresh sessions; short-lived 15-minute access JWTs; AES-256-GCM encryption for stored YouTube OAuth credentials; one-time, expiring OAuth state.
   - Outstanding security evidence: validate the new MFA flow with database-backed API and browser-level end-to-end tests; verify CSRF/origin behavior in browser-level tests; review all authorization/workspace boundaries and upload ownership paths. These are not yet signed off.
2. API, web, extension, worker, and deployment workflows pass on the final PR head.
3. End-to-end tests cover the primary creator journey, workspace isolation, and subscription entitlements.
4. Database migrations apply to a clean database and backup/restore is verified on a disposable target.
5. Production Compose configuration and container builds pass; startup, health checks, graceful shutdown, and rollback procedures are validated without deploying production.
6. Operational runbooks cover monitoring, backup, restore, incident response, credential rotation, and data deletion.
7. Beta onboarding, support, privacy/terms review, known limitations, and launch checklist are prepared.
8. A separate explicit owner decision authorizes any actual infrastructure provisioning, production deployment, payment activation, or spending.

## Delivery approach

Phase 8 is one integrated production-readiness assignment, not a sequence of separately accepted sub-phases. Work across security, reliability, end-to-end product validation, recovery, operations, and beta preparation must be coordinated against the acceptance gates above. Do not declare intermediate sub-phases complete or begin Phase 9 while any Phase 8 gate remains open.

The delivery sequence is:

1. Complete the source, dependency, infrastructure, and test-coverage audit across the whole application.
2. Implement the related security, reliability, product-flow, recovery, and operations changes as one coordinated Phase 8 change set wherever practical.
3. Run the complete API, web, extension, repository, security, and deployment CI suite against the final PR head; fix failures and rerun.
4. Attach reproducible test output, operational evidence, documented residual risks, and beta-readiness materials to this PR.
5. Review every acceptance gate together. Keep this PR in draft until the complete evidence set is ready.

No production deployment, paid provisioning, payment activation, DNS change, or spending is implied by completing this engineering work. Those remain separate explicit owner decisions.

## Current inventory notes

- API liveness is dependency-independent. Readiness now checks PostgreSQL and Redis, returns only sanitized dependency states, and bounds the Redis probe to two seconds. It does not expose connection strings, credentials, hostnames, or raw dependency errors.
- Phase 52 adds private-network worker liveness/readiness and Prometheus-compatible notification outbox metrics. External collection, named alert routing, and live failure/restart exercises remain operator/environment gates.
- Production Compose currently runs Prisma migrations in the API container startup command. This needs an explicit single-run migration strategy and rollback review before real production use.
- The deployment CI validates shell syntax, Compose configuration, and image builds, but does not yet exercise backup/restore or full service startup.
- The API CI now creates a PostgreSQL custom-format dump after clean migrations, restores it into a separate disposable database, and verifies restored probe rows. This validates the PostgreSQL dump/restore toolchain without targeting any production or persistent environment; it does not yet verify the production Compose backup script, off-host copies, retention, or a full application recovery.
- The self-hosted runbook documents local PostgreSQL dumps and off-VM copy expectations; automated off-site backup is not yet established.
- The existing CI API tests are phase-specific Node tests; broad browser-level end-to-end coverage remains to be added.
- Initial authentication review found cookie-setting routes did not independently validate browser request origins. Phase 8 now checks configured trusted origins on register/login/refresh/logout and applies tighter route-specific throttles to sensitive authentication actions. Regression tests have been added; final-head CI must validate them.
- The new production dependency audit initially detected seven advisories (four high, three moderate) across PostCSS, deepmerge-ts, effect, and uuid. Root pnpm overrides now select patched versions (PostCSS 8.5.23, deepmerge-ts 8.0.0, effect 3.22.1, uuid 11.1.1); the subsequent low-threshold production audit passed. API and production-image compatibility checks are still required before considering the dependency remediation complete.
- The auth review confirms Argon2id password hashing, hashed refresh/auth tokens, rotating refresh sessions, password-reset session revocation, 15-minute access JWTs, one-time OAuth state, and AES-256-GCM encryption of YouTube OAuth credentials. These are useful existing controls, not a substitute for a full security assessment.
- MFA implementation is underway. Phase 8 now includes RFC 6238-compatible six-digit TOTP, ±1 time-step verification, AES-256-GCM secret encryption, otpauth URI generation, and high-entropy recovery-code generation with a separate keyed-hash pepper (`apps/api/src/auth/mfa.crypto.ts`). Prisma storage and migration now add encrypted secret, enabled timestamp, last accepted TOTP step, and hashed single-use recovery-code rows. API endpoints support authenticated enrollment, confirmation, login challenge, and recovery-code use; challenge tokens expire after five minutes and are stored as hashed one-time auth tokens, TOTP step consumption is guarded against replay, and recovery-code consumption uses an atomic update. Session rows record MFA verification assurance; access-token and refresh-token paths reject privileged sessions that have not completed MFA. The web dashboard includes authenticator enrollment, a mandatory setup screen for newly registering workspace owners and administrators, and a login challenge/recovery screen. Password login returns a short-lived setup challenge instead of a session for privileged users without MFA; refresh and access-token guards also block privileged sessions that have not completed MFA. Sessions now record MFA assurance, and enabling MFA on an existing account marks the current session verified while revoking other sessions. Cookie-setting MFA completion checks trusted origins. Automated tests cover cryptographic primitives and owner/admin enrollment gating; full database-backed API/browser E2E, recovery lifecycle, and role-change edge cases remain outstanding. Before enabling MFA, configure `MFA_ENCRYPTION_KEY` and `MFA_RECOVERY_PEPPER` as separate base64-encoded 32-byte keys; never commit either value. Do not store plaintext TOTP secrets or recovery codes. Do not treat MFA as launch-ready until the remaining role-policy, recovery, browser, and end-to-end gates are tested. Access JWTs are now session-bound: every protected request verifies that the referenced session exists, belongs to the token subject, remains unrevoked, and has not expired. Automated guard regression tests cover active, revoked/expired, malformed, and invalid tokens.

## Current audit findings (2026-12-11)

- The latest verified PR head is `80b387c303337c53728eff1ec1d4a5247dc5946a`; API, web, extension, repository, security, and deployment workflows all completed successfully on that SHA. This is CI evidence only, not Phase 8 acceptance.
- The current repository has API Node regression tests and a disposable PostgreSQL dump/restore check, but no browser E2E runner or browser-level creator-journey suite is present. The web workflow currently typechecks and builds; it does not exercise browser flows.
- The MFA login challenge and recovery-code/TOTP proof are consumed transactionally. The privileged-account MFA setup challenge is currently a short-lived signed JWT rather than a server-side single-use challenge; enrollment replay/concurrency behavior needs explicit database-backed tests and hardening.
- Workspace-scoped upload endpoints authorize active workspace membership and editor-level roles, and query analyses by both workspace and analysis ID. The product policy for creator-only ownership versus shared workspace visibility must be made explicit and tested; the `createdByUserId` field exists but is not currently used as an access restriction.
- Workspace role changes and member removal update membership and audit records, while access-token validation checks current privileged membership for MFA requirements. Session-revocation behavior for membership/role changes still needs an explicit policy and regression coverage.
- API and worker processes enable shutdown hooks; the BullMQ queue and worker close on module destruction. Phase 52 adds an independent private-network health endpoint for the notification outbox worker. Restart/retry behavior under Redis/database failure and external alert delivery still need repeatable environment evidence.
- Payment collection remains disabled: no provider is registered, non-free plan changes cannot initiate checkout, and verified webhook events are stored but do not activate paid access.
- The production backup script now validates a private temporary dump before publishing it and creates a checksum. The current CI restore test uses PostgreSQL 16 tools in a disposable database; production-script retention, checksum verification, off-host copy, and recovery-time procedures still need explicit validation.

## Progress log

- 2026-12-11: Began 8B recovery validation by hardening the production PostgreSQL backup script: dumps are written privately to a temporary file, rejected if empty or invalid, atomically published only after `pg_restore --list` validation, and accompanied by a SHA-256 checksum. Retention runs only after a verified backup exists; both dump and checksum remain local until an operator copies them off-host. CI validation is pending.
- 2026-12-11: Security review found that MFA proof consumption (recovery code or TOTP step) and login-challenge consumption were separate database writes. They now execute in one Prisma transaction so a failed/replayed challenge cannot burn a valid recovery code or TOTP step. Added a regression test for rollback when a challenge has already been used. Final-head CI validation is pending.
- 2026-12-11: Added an isolated PostgreSQL backup/restore verification to API CI. It creates a custom-format dump from the disposable CI database, restores it into a separately named disposable database, and verifies restored rows; cleanup drops only that restore-test database. This is an initial recovery test, not production backup certification.
- 2026-12-10: Phase 7 merged to `develop` as `133fc55702b6f3895c96e048f5f0c76ab9aa00aa`.
- 2026-12-10: Phase 8 branch created from the completed `develop` head. Initial readiness inventory recorded.
- 2026-12-10: 8A hardening started. API, worker, and web production images now explicitly run as the unprivileged `node` user; API/web runtime files are owned by that user. Production API, worker, and web Compose services disable privilege escalation. Repository CI now enforces non-root runtime configuration with a regression check.
- 2026-12-10: API readiness now checks PostgreSQL and Redis; Redis probing has a two-second bound. Added tests for healthy dependencies, independent liveness, sanitized database/Redis failures, and HTTP 503 readiness behavior.
- 2026-12-11: Authentication security review started. Added trusted-origin enforcement to register/login/refresh/logout and route-specific throttling for login, registration, email verification, and password recovery. Added Node regression tests for allowed, disallowed, malformed, and missing Origin headers. Follow-up items include MFA database-backed/browser E2E verification and browser-level CSRF verification. Access-token revocation semantics are now session-bound and covered by guard regression tests.
- 2026-12-11: Added production dependency auditing to Security Checks. Initial audit found seven advisories; patched-version overrides were added for PostCSS, deepmerge-ts, effect, and uuid. The next production dependency audit passed at low severity threshold.
- 2026-12-11: Access JWTs are now bound to active server-side sessions; the guard checks session ID, user ID, revocation state, and expiry on every protected request. Added regression tests for active, revoked/expired, malformed, and invalid tokens.
- 2026-12-11: YouTube OAuth callback now revalidates the initiating user's workspace membership before storing refreshed credentials, closing the stale-consent/member-removal gap. API CI passed on tested head `62a2443`, including Prisma validation, clean-database migrations, typecheck, build, and upload-intelligence integration tests. Deployment CI also passed production Compose validation and API/worker/web image builds on that head.
- 2026-12-11: Added additional regression coverage ensuring untrusted origins cannot register accounts, rotate refresh sessions, or revoke sessions through cookie-backed browser routes. These newly added tests still require a fresh API CI run on the resulting branch head.
- 2026-12-12: Removed permissive credentialed CORS reflection. Browser origins are now accepted only when they exactly match an explicit `CORS_ORIGINS` entry; malformed, opaque, path-bearing, lookalike, and unconfigured origins receive no cross-origin permission. Requests without an Origin header remain compatible with non-browser clients. Added focused regression coverage for the CORS policy. Workspace upload authorization currently follows a shared-workspace policy: active OWNER/ADMIN/EDITOR members can access workspace analyses, while VIEWERs and removed members cannot; every analysis lookup is scoped by both workspace ID and analysis ID, and private frame URLs are issued only after membership and analysis checks.
- 2026-12-12: Extended browser-origin regression coverage to MFA login and mandatory MFA enrollment completion, both of which issue refresh-session cookies. Expanded upload authorization tests to verify removed members are denied across draft creation, multipart upload, upload URL issuance, completion, listing, reading, feedback, outcome tracking, and cancellation before any upload record or storage resource is touched. Final-head API and web workflow results are pending.


## Phase 8 finalization evidence (2026-12-12)

- Added `docs/engineering/PHASE-8-OPERATIONS-RUNBOOK.md` covering separate Multi-Factor Authentication key custody, loss/recovery limitations, safe rotation boundaries, database backup/off-host copy/restore, beta monitoring objectives, incident response, credential rotation, rollback, data deletion, and beta entry controls.
- Added separate placeholder-only `MFA_ENCRYPTION_KEY` and `MFA_RECOVERY_PEPPER` entries to `.env.production.example`. They are intentionally different settings; actual secret values must be generated and held outside Git.
- Hardened `scripts/deploy/restore-postgres.sh` to require the adjacent SHA-256 manifest and verify it before asking for destructive restore confirmation.
- Hardened backup publication so the checksum manifest is created privately and published atomically with the validated dump. The manifest stores only the dump basename, so a copied dump/manifest pair remains verifiable from another directory or host.
- Added `scripts/deploy/backup-postgres.phase8.test.sh` and wired it into Deployment CI. It exercises successful publication, archive validation, portable checksum verification, file/directory permissions, seven-day retention, and cleanup after a simulated dump failure using isolated command stubs. It does not connect to or modify any live database.
- The existing PostgreSQL-backed tests cover database-persisted MFA enrollment, recovery-code single use, session revocation, privileged role promotion, and session MFA assurance. The existing Playwright tests remain mocked at the API boundary; they validate dashboard journeys and request behavior but are not a real browser-to-API/database integration test.
- A full application recovery drill, off-host backup destination verification, real alert delivery, and live dependency-failure exercise require a separately provisioned isolated environment and named operator. No production resources are provisioned or altered by this phase work.

### Finalization status

The current source-level work is substantially implemented, but Phase 8 must remain unaccepted until the latest six required GitHub Actions workflows complete successfully on the same final head and the remaining environment-dependent evidence is explicitly marked as either completed in an isolated test environment or blocked from beta by an owner-approved mitigation. A successful image build or mocked browser test must not be represented as proof of live operational readiness.


- 2026-12-12: A browser/API boundary review found that the refresh cookie path did not cover the dashboard's rewritten `/api/auth/*` routes. The cookie path is now `/api`, which remains scoped to the API surface and is compatible with direct `/api/v1/*` access.
- 2026-12-12: Added a real Playwright browser journey backed by a disposable PostgreSQL database. Web CI now migrates a clean database, seeds an MFA-enabled workspace owner with ephemeral test credentials, starts the actual API, and exercises password sign-in, database-backed recovery-code verification, HttpOnly refresh-cookie scope, and a full page reload that must refresh the session. This supplements rather than replaces the mocked dashboard journeys.
- 2026-12-12: The browser CI creates ephemeral Multi-Factor Authentication encryption/pepper and test login values at runtime. They are not stored in the repository or reused outside the disposable workflow.


- 2026-12-12: Added a second backup recovery layer in API CI: `scripts/deploy/backup-postgres.postgres-ci.sh` runs the actual production backup and restore scripts against the workflow's disposable PostgreSQL 16 container. It verifies restored probe rows in a separately created database and cleans up the database, test table, temporary environment file, and generated backup artifacts. This is isolated CI data only; it is not a live-environment recovery drill.
- 2026-12-12: Extended the mocked backup regression test to check that checksum tampering blocks the destructive restore command before Docker/PostgreSQL is invoked.


- 2026-12-12: The real API bootstrap check exposed a NestJS dependency-injection defect: several feature modules registered `AccessTokenGuard` without importing the module that provides `JwtService`. `AuthModule` now exports its configured `JwtModule` and shared guard, and workspace, YouTube, intelligence, dashboard, billing, and upload-intelligence modules import the shared authentication module rather than constructing an incomplete local guard provider.
- 2026-12-12: The operations runbook now explicitly records the remaining beta boundaries: authentication throttling is process-local (not distributed across API replicas), and worker heartbeat/queue-depth metrics are not yet exposed. These are documented launch restrictions, not capabilities claimed as already implemented. The live API/browser workflow must pass after the dependency-injection fix before the browser acceptance gate can be signed off.


- 2026-12-19: Phase 52 adds private-network notification worker liveness/readiness endpoints and operational metrics for heartbeat freshness, consecutive polling errors, pending email outbox depth, terminal failures, and delivery outcomes. The worker health check is included in production Compose. External metrics collection, alert routing, off-host backup execution, and a timed recovery drill remain operator/environment gates; no paid provider or production service is configured.
