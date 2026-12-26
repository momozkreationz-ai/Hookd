# Hookd System Overview

## Architectural shape

Hookd uses a coordinated monorepo with independently deployable application services. The initial backend is modular; services are separated when workload, security, scaling, or release independence justifies it.

## Planned applications

- `apps/web`: Next.js and TypeScript creator dashboard.
- `apps/api`: NestJS and TypeScript central API and business logic.
- `apps/extension`: WXT and TypeScript Chrome extension.
- `apps/intelligence`: Python and FastAPI AI/ML service.
- `apps/workers`: background jobs and scheduled ingestion.
- `apps/mobile`: future Flutter/Dart mobile client.

## Shared packages

- `packages/contracts`: API schemas and shared contracts.
- `packages/api-client`: generated typed API client.
- `packages/types`: shared TypeScript types where appropriate.
- `packages/ui`: reusable web UI components.
- `packages/config`: shared tooling configuration.

Flutter and Python retain their native package and dependency tooling; they are not forced into the pnpm workspace.

## Data and infrastructure

- PostgreSQL is the source of truth for structured application data.
- pgvector supports semantic similarity where justified.
- Redis supports caching and background job queues.
- BullMQ manages TypeScript background jobs.
- Cloudflare R2 stores assets and short-lived upload objects.
- Cloudflare Workers hosts the Next.js dashboard.
- Render hosts the NestJS API; the initial free validation mode co-locates the notification outbox poller in the API process because Render does not offer free background-worker instances.
- Neon provides managed PostgreSQL; Upstash provides Redis-compatible queue/cache infrastructure; Resend provides transactional email.
- GitHub hosts source control and runs pull-request checks and controlled deployment automation.
- GitHub Actions provides CI and controlled deployment automation.

## Trust boundaries

Clients communicate with the central API. The API enforces identity, workspace authorization, entitlements, quotas, and audit requirements. Internal AI and worker services receive narrowly scoped authenticated requests. They do not independently decide customer permissions or billing entitlements.

## Data principles

Historical platform metrics are timestamped observations with source and quality metadata. Missing metrics are not zero. Platform-specific metrics are not assumed to be equivalent. Creator identities across platforms are linked only when evidence supports the match.

## Upload Intelligence

Creators explicitly select or authorize video access. Upload objects are private, short-lived, size/type constrained, and removed according to retention policy. Derived analyses and recommendation evidence are retained only according to documented product settings and consent. Recommendations remain under creator control; no automatic publishing or metadata mutation occurs without explicit action.
