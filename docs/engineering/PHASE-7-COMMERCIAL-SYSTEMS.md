# Phase 7 — Commercial Systems

## Goal

Deliver the commercial foundation for Hookd without enabling any real payment collection or introducing a paid infrastructure dependency. The phase covers plan catalogues, workspace subscriptions, payment-provider adapters, entitlements, usage metering, onboarding state, and notification records.

## Non-negotiable safety rules

- No payment provider is considered active until its credentials, webhook verification, settlement configuration, and production acceptance tests are explicitly configured.
- No card, bank, or mobile-money charge may be initiated by a default or fallback path.
- A missing provider configuration must fail closed: paid checkout is unavailable, not simulated as paid.
- Provider webhooks must be signature-verified and idempotent before they can change subscription or invoice state.
- Store provider references and transaction metadata, never raw card or bank credentials.
- All subscription, usage, invoice, onboarding, and notification records are workspace-scoped.
- Enforce workspace membership and OWNER/ADMIN permissions for billing mutations.
- Preserve a no-cost development path. No Oracle verification, hosting upgrade, or paid cloud resource is required for this phase.

## Integrated delivery scope

### 1. Plan catalogue
- Versioned, database-backed plan definitions with active/retired state.
- Configurable currency, billing interval, price, feature flags, and quantitative limits.
- A zero-cost plan for development and evaluation.
- Paid plans remain non-purchasable until the owner configures approved prices and a payment provider.

### 2. Payment-provider boundary
- A provider-neutral adapter contract for checkout creation, webhook verification, subscription cancellation, and invoice retrieval.
- Provider registry and explicit provider enablement.
- Idempotent webhook event ledger and auditable state transitions.
- No hard dependency on one payment provider. Mobile-money, bank, and card providers can be added behind the same contract after provider selection.

### 3. Subscriptions and entitlements
- Workspace subscription lifecycle and historical records.
- Entitlement resolution from the active plan, including feature flags and limits.
- Graceful handling of trial, active, past-due, cancelled, and incomplete states.
- Server-side entitlement checks are authoritative; UI visibility is not authorization.

### 4. Usage metering
- Append-only, idempotent usage events with metric, quantity, period, and provenance.
- Period summaries and limit evaluation.
- Meter expensive AI, research, upload-analysis, and workspace-seat usage through server-side service calls.
- Never trust client-submitted usage totals.

### 5. Onboarding and notifications
- Persisted workspace onboarding checklist and completion state.
- Notification outbox with delivery status, retry-safe identifiers, and email-channel integration.
- Welcome, verification, onboarding reminder, subscription, invoice, and usage-threshold notification templates.
- Notification failures must not roll back the primary business transaction.

## Acceptance criteria

- Prisma/database migration is repeatable and preserves existing workspace data.
- API endpoints enforce authentication, workspace isolation, and billing-role permissions.
- Provider-unconfigured checkout fails closed without creating a paid or active subscription.
- Webhook processing is signature-verified, idempotent, and auditable.
- Entitlement and usage services have unit/integration coverage, including boundary and duplicate-event cases.
- Onboarding and notification state is persisted and workspace-scoped.
- Web dashboard exposes plan, subscription, usage, and onboarding status without exposing provider secrets.
- Repository CI, API CI, web CI, extension CI, and security checks pass on the phase PR head.
- No live payment is enabled as part of development or CI.

## Decisions deliberately deferred

The following require explicit product-owner approval and must not be guessed:
- Final plan names, prices, currencies, billing intervals, and limits.
- Initial payment providers and country-specific settlement methods.
- Production webhook secrets and payment credentials.
- Whether trials, discounts, annual billing, or manual invoicing are enabled at launch.

## Delivery approach

Implement the backend, database, dashboard, tests, and documentation as one integrated Phase 7 pull request. Keep provider implementations disabled until the product-owner decisions above are supplied.