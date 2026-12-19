# Phase 8 operational readiness runbook

This runbook is an engineering handover. It does not authorize production provisioning, deployment, spending, or opening a public beta.

## Multi-Factor Authentication (MFA) key custody

Hookd uses two independent 32-byte secrets:

- `MFA_ENCRYPTION_KEY`: base64-encoded 32-byte key used by AES-256-GCM to encrypt authenticator (time-based one-time password, TOTP) secrets stored in PostgreSQL.
- `MFA_RECOVERY_PEPPER`: a different base64-encoded 32-byte key used as the HMAC-SHA-256 pepper when hashing recovery codes.

Generate each independently with a cryptographically secure random generator, for example:

```sh
openssl rand -base64 32
openssl rand -base64 32
```

Do not use the same value for both settings. Put the values directly into the deployment platform's secret manager; do not put real values in Git, a checked-in environment file, issue comments, screenshots, shell history, logs, or support tickets. The repository environment example contains placeholders only. Restrict read access to the smallest operator group and audit access to the secret store.

### Backup and recovery of keys

Database backups are not sufficient to recover MFA. Keep an encrypted, access-controlled escrow copy of both key values in a secret manager or approved offline secrets vault, separately from database backup storage. Test that an authorized recovery operator can retrieve them. Do not put the keys beside database dumps or in the same storage account/container as the only backup copy.

If `MFA_ENCRYPTION_KEY` is lost, existing encrypted authenticator secrets cannot be decrypted. Users must be guided through account recovery and authenticator re-enrollment; do not silently replace the key and assume existing MFA remains usable.

If `MFA_RECOVERY_PEPPER` is lost, stored recovery-code hashes cannot be validated against newly supplied codes. Users will need an alternate verified account-recovery path and must generate new recovery codes after regaining access. The application currently does not provide a transparent pepper-rotation migration.

### Rotation policy and limitations

There is no key-version field or dual-key decryption support in the current schema. Therefore, do not perform an in-place key replacement while users have enrolled authenticators: doing so makes existing encrypted secrets unreadable. A safe fleet-wide encryption-key rotation requires a separately reviewed migration that can decrypt with the old key, re-encrypt with the new key, verify every record, and only then retire the old key. This migration is not implemented by this phase and must be completed before promising routine zero-downtime rotation.

Recovery pepper rotation cannot re-hash existing recovery codes because plaintext codes are deliberately not stored. Rotation requires users to re-authenticate and regenerate codes through a supported product flow; that bulk/forced reset workflow is not currently implemented. Until then, preserve the pepper securely and treat loss as a recovery incident, not a routine rotation.

## PostgreSQL backup procedure

Run the backup from the deployment host with Docker Compose available and a protected `.env.production` file:

```sh
scripts/deploy/backup-postgres.sh
```

The script creates a custom-format PostgreSQL dump through a private temporary file, checks that it is non-empty, validates the archive with `pg_restore --list`, atomically publishes the dump, writes a SHA-256 checksum, and restricts permissions. Retention removes local dump/checksum pairs older than seven days only after a new backup validates. The script prints the path; record the outcome without copying secrets into the record.

Immediately copy both the `.dump` and its adjacent `.dump.sha256` file to an independently administered off-host destination. Encrypt backups in transit and at rest, restrict access, and retain at least one copy outside the deployment host and its failure domain. The repository does not configure an off-host backup provider or prove that an operator has completed that copy.

## Restore procedure and safeguards

1. Select the intended dump and its adjacent checksum file from the off-host copy.
2. Verify the checksum before restore. The restore script now refuses to run if the checksum is absent or invalid.
3. Confirm the target database and maintenance window with the service owner. Never point this procedure at production during CI or an unapproved exercise.
4. Run `scripts/deploy/restore-postgres.sh path/to/backup.dump` and type `RESTORE` only after verifying the target and backup identity.
5. Restore runs with PostgreSQL's `--exit-on-error`; inspect command output and database logs.
6. Verify migration state, critical row counts, user/workspace access, and application health. Restart API and worker only after database validation. Keep external traffic closed until smoke checks pass.
7. Record restore start/end time, selected backup timestamp, checksum result, operator, outcome, and any data-loss window.

The script performs a destructive restore using `--clean --if-exists`. A real restore drill must use an isolated disposable database or a separately provisioned recovery environment, never a live customer database.

## Beta service objectives and monitoring

For an invited beta, proposed initial objectives (not yet measured production guarantees):

- API availability: 99.5% per calendar month, excluding announced maintenance.
- API request latency: monitor p50 and p95 separately; investigate sustained p95 above 1.5 seconds for normal authenticated reads.
- API errors: alert on sustained 5xx rate above 2% over a 10-minute window.
- Worker: the dedicated notification worker now exposes private-network `/health/live`, `/health/ready`, and `/metrics` endpoints. Readiness degrades after three consecutive polling errors or when the last successful poll is older than 30 seconds. Metrics include pending email outbox depth, terminal failures, successful deliveries, and failed delivery attempts. Alert when `time() - hookd_notification_outbox_oldest_pending_timestamp_seconds > 600` (only when the timestamp is greater than zero), terminal failures rise, or readiness is not healthy. Alert on a stale heartbeat when `time() - hookd_worker_last_success_timestamp_seconds > 30`. These endpoints are not published publicly and no external collector or alert route is configured; the operator must connect and test them before beta.
- PostgreSQL: alert on storage above 80%, connection saturation, failed backups, and backup age above 24 hours.
- Redis: alert on memory pressure, unavailable health checks, and queue backlog growth.
- Security: alert on repeated authentication throttling, elevated MFA failures, suspicious session churn, and secret-scanning/dependency-audit failures.

These are proposed beta thresholds. No production monitoring provider or external alert route is configured by this code change. Before inviting users, assign an operator to receive alerts and test the alert path.

## Incident response, credential rotation, and rollback

1. Triage and record incident time, affected service/workspace scope, symptoms, and evidence. Do not copy access tokens, refresh cookies, authenticator secrets, recovery codes, or customer payloads into logs or tickets.
2. For suspected account compromise, revoke affected sessions using the supported account/session administration path, reset credentials through the verified recovery process, and require MFA re-verification where applicable.
3. For Google/YouTube OAuth compromise, revoke the affected provider grant in the provider console and rotate the client secret only through the secret manager; then reconnect affected workspaces.
4. For database, object-storage, email, or AI-provider credential exposure, rotate the affected credential at the provider first, update the secret store, restart only the dependent services, and verify health. Review logs for accidental disclosure.
5. For a bad application release, stop rollout, preserve logs/metrics, and redeploy the last known-good immutable image. Do not roll back database migrations automatically; review migration compatibility and use a forward fix unless a separately tested rollback exists.
6. Preserve relevant audit records, notify affected users through the approved support channel when required, and document containment, recovery, and follow-up actions.

## Data deletion and privacy operations

Before an external beta, publish reviewed privacy and terms documents that explain data categories, purposes, retention, connected-account access, user rights, deletion requests, and support contact. Verify deletion across PostgreSQL records, object storage, derived frames, queued jobs, logs where applicable, and provider-side OAuth grants. The current retention settings include source videos (24 hours after processing) and derived assets (30 days); verify actual worker cleanup and backup expiry behavior before making a public promise. Backups may retain deleted records until their scheduled expiry; disclose and operationalize that window.

A user deletion request must be authenticated, scoped to the correct account/workspace, audited, and checked for legal/security retention exceptions. Revoke provider credentials and sessions, delete or anonymize eligible records, remove stored media and derived assets, and document backup-expiry handling. Do not claim deletion is complete until each applicable store is checked.

## Beta entry checklist

- [ ] Owner approves the beta cohort and named support contact.
- [ ] Privacy policy, terms, acceptable-use rules, and data-retention statements receive legal/product review.
- [ ] Production secrets are independently generated, stored, access-restricted, and recoverable; MFA key limitations above are accepted.
- [ ] Backup job schedule, off-host destination, checksum verification, retention, and alerting are operational and a restore drill has passed.
- [ ] API, web, worker, database, Redis, and backup monitoring has a named recipient and a tested alert route.
- [ ] Real-device browser smoke tests cover registration, email verification, MFA enrollment/login/recovery, workspace switching, upload authorization, and logout.
- [ ] Google OAuth callback URLs, object-storage permissions, email delivery, domain/TLS, and firewall rules are verified by the owner.
- [ ] Payment collection remains disabled unless separately authorized.
- [ ] Known limitations and incident escalation are provided to beta participants.
- [ ] Rollback image and database recovery plan are recorded before release.

## Current evidence boundaries

- GitHub Actions passing proves the tested commit passed the configured jobs; it does not prove live infrastructure, off-host backup completion, real alert delivery, legal review, or production recovery.
- The API workflow's disposable PostgreSQL dump/restore check validates PostgreSQL tooling and restored probe rows. The backup-script test added in Phase 8 validates script behavior with mocked Docker/PostgreSQL commands; neither substitutes for a timed full application restore drill on an isolated recovery environment.
- Browser tests that mock API responses validate dashboard behavior, not full browser-to-real-API/database integration.
- Production Compose builds validate images and configuration, not live startup, graceful shutdown under real dependency failure, or a production rollback.


## Explicit pre-beta security and reliability limitations

- Authentication throttles currently use the NestJS in-process throttler store. Limits are effective per API process, not shared across multiple replicas. Before horizontal scaling or public signup, add a shared Redis-backed throttle store or enforce equivalent centralized limits at a trusted edge/WAF. Do not assume the current limits stop distributed credential stuffing across multiple API instances.
- The API exposes liveness and PostgreSQL/Redis readiness. Phase 52 adds a dedicated notification-worker heartbeat/readiness endpoint and queue-depth/failure metrics on the private Compose network. The worker is still a single supervised process; connect its private metrics to a collector and a named alert recipient before beta, and keep the beta cohort restricted until that alert path is tested.
- No monitoring vendor, paging route, or automated off-host backup destination is configured by this repository. The operator must provision and test those separately before external beta access.
- The current database-backed CI recovery test runs the production backup and restore scripts against a separate disposable PostgreSQL database and verifies restored rows. It is repeatable engineering evidence, not a timed disaster-recovery exercise with real object storage, email, OAuth, and service restoration.
- The current browser-to-real-API test is designed to prove login, recovery-code use, refresh-cookie scope, and session persistence against disposable PostgreSQL. It must pass in Web CI before Phase 8 can be accepted.


## GitHub Actions runner-allocation failure (2026-12-12)

The Phase 8 pull request is in a private repository. The latest six workflow runs on commit `ab7b51b0366b453d4243ec24506186ae887a5afe` all terminated before execution: each job completed as failure in approximately 2–3 seconds, with runner ID `0`, no runner name, and zero executed steps. Re-running the failed jobs reproduced the same result. This is not evidence of a failing build or test; no runner executed the workflow.

**Do not increase spending limits or add a payment method as a troubleshooting shortcut.** First inspect the failed job's run-summary annotation in GitHub, then the repository owner's **Settings → Billing and licensing → Usage** for Actions included usage and any spending/budget block. GitHub's current billing documentation states that private repositories consume the owner's included compute allowance and additional usage can be blocked when the allowance is exhausted and no valid payment method is configured. GitHub Free currently lists 2,000 standard-runner minutes per month for private repositories; confirm the actual plan and current billing-cycle usage in the account rather than assuming the quota is exhausted.

Also confirm **Repository Settings → Actions → General** allows GitHub Actions and GitHub-hosted runners. If billing and policy are clear but the annotation still shows pre-runner failure, provide GitHub Support with the run IDs below and the UTC timestamps; do not modify application code to chase a failure that occurs before checkout.

Affected run IDs:
- API CI: `48906041863`
- Security Checks: `48906041777`
- Extension CI: `48906041809`
- Web CI: `48906041851`
- Repository CI: `48906041887`
- Deployment CI: `48906041837`

After runner allocation is restored, rerun all six workflows on the same final commit, inspect the real browser-to-API/PostgreSQL journey, and only then sign off Phase 8.
