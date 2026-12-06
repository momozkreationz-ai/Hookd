# Hookd Security Baseline

This baseline applies from the first implementation milestone.

## Identity and authorization
- Use established password hashing and secure session/token handling; never store plaintext passwords.
- Enforce authorization on every protected API operation.
- Scope customer-owned records to an authorized workspace.
- Use PostgreSQL Row-Level Security as defense in depth where applicable.
- Apply least-privilege roles to users, services, and deployment credentials.

## Secrets and integrations
- Keep secrets in environment-specific secret stores, never in Git.
- Encrypt OAuth tokens and restrict token access.
- Never expose platform credentials, database credentials, or AI provider keys to browser clients.
- Request only platform permissions required for a feature.
- Use documented platform APIs and comply with their terms and developer policies.

## Uploads and media
- Require explicit creator authorization for file access.
- Use private, short-lived upload/download URLs.
- Validate file size, declared content type, and actual file format.
- Isolate media processing and apply resource/time limits.
- Define retention and deletion behavior before enabling uploads.
- Do not retain raw video by default after processing unless the creator explicitly opts in.

## Application security
- Validate all external input at service boundaries.
- Apply rate limits, quotas, and abuse controls.
- Protect state-changing browser requests against CSRF where cookie sessions are used.
- Configure CORS narrowly.
- Use TLS for all external traffic and authenticated service-to-service communication.
- Avoid logging credentials, tokens, private media URLs, or unnecessary personal data.

## Reliability and operations
- Maintain structured logs with correlation/request IDs.
- Record security-sensitive events in audit logs.
- Scan dependencies and secrets in CI.
- Back up persistent data and test restoration.
- Keep staging and production isolated.
- Document incident response and credential rotation procedures before public launch.

## Release gate
No production release may bypass security checks, database migration review, environment validation, health checks, or rollback planning.
