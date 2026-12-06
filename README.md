# Hookd

**Hookd** is the temporary working name for InfiniTechnologies' creator intelligence platform. The permanent product name remains subject to naming, domain, and trademark research.

## Product direction

Hookd helps creators and agencies understand creator and video performance, research competitors, discover trends and underserved content opportunities, and make better publishing decisions.

The initial platform focus is YouTube. Planned capabilities include creator and channel intelligence, niche discovery, outlier detection, trend analysis, competitor research, AI recommendations, agency workspaces, and the flagship **Upload Intelligence** workflow delivered through a Chrome extension.

## Architecture

Hookd is organized as a coordinated monorepo with independently deployable services:

- `apps/web` — Next.js dashboard
- `apps/api` — NestJS central API
- `apps/extension` — WXT Chrome extension
- `apps/intelligence` — Python/FastAPI intelligence service
- `apps/workers` — background processing
- `apps/mobile` — future Flutter application
- `packages/*` — shared TypeScript contracts, clients, UI, and configuration
- `infrastructure/*` — Docker, deployment, database, and monitoring configuration
- `docs/*` — architecture, security, API, and engineering documentation

Core infrastructure: PostgreSQL with pgvector, Redis/BullMQ, Cloudflare R2, Railway, and GitHub Actions.

## Engineering principles

1. Preserve working code and avoid unnecessary rewrites.
2. Keep business logic and authorization in the central API.
3. Isolate customer data by workspace.
4. Use documented, authorized platform integrations.
5. Treat historical metrics as timestamped observations with provenance.
6. Meter expensive AI and media-processing operations.
7. Test meaningful changes automatically in CI.
8. Never represent planned functionality as implemented.

## Project status

The repository has been created. The implementation foundation is being established. Product and architecture documents describe the intended design; they do not imply that the corresponding services are already implemented.

See [the engineering implementation plan](docs/engineering/IMPLEMENTATION-PLAN.md) as it is added.
