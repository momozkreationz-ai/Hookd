# Hookd

**Hookd** is the temporary working name for InfiniTechnologies' creator intelligence platform. The permanent product name remains subject to naming, domain, and trademark research.

## Product direction

Hookd helps creators and agencies understand creator and video performance, research competitors, discover trends and underserved content opportunities, and make better publishing decisions.

The initial platform focus is YouTube. Planned capabilities include creator and channel intelligence, niche discovery, outlier detection, trend analysis, competitor research, AI recommendations, agency workspaces, and the flagship **Upload Intelligence** workflow delivered through a Chrome extension.

## Repository architecture

This repository is a coordinated monorepo:

- apps/web — Next.js dashboard
- apps/api — NestJS central API, Prisma database schema/migrations, and BullMQ worker entry point
- apps/extension — WXT Chrome extension
- packages/* — shared TypeScript contracts, clients, UI, and configuration as they are introduced
- infrastructure/docker — local development and production Docker Compose definitions
- docs/* — architecture, security, API, engineering, and deployment documentation

Core infrastructure: PostgreSQL with pgvector, Redis/BullMQ, S3-compatible media storage, Docker Compose, Caddy, and GitHub Actions. Railway remains documented as an optional provider-specific deployment path; the initial staging target is a self-hosted free-tier VM.

## Engineering principles

1. Preserve working code and avoid unnecessary rewrites.
2. Keep business logic and authorization in the central API.
3. Isolate customer data by workspace.
4. Use documented, authorized platform integrations.
5. Treat historical metrics as timestamped observations with provenance.
6. Meter expensive AI and media-processing operations.
7. Test meaningful changes automatically in CI.
8. Never represent planned functionality as implemented.
9. Keep production secrets out of source control.

## Project status

The repository contains the active web, API, extension, database and upload-worker foundations. Production deployment is being prepared as a provider-neutral Docker Compose stack so staging can run without a Railway paid plan.

See the [self-hosted free-tier deployment runbook](docs/deployment/SELF-HOSTED-FREE-TIER.md) for the current deployment target and the [engineering implementation plan](docs/engineering/IMPLEMENTATION-PLAN.md) for the wider roadmap.
