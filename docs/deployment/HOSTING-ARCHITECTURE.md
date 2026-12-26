# Hookd hosting architecture

## Decision

Use a split-provider architecture so each platform has one clear responsibility:

| Responsibility | Provider | Hookd component |
|---|---|---|
| Dashboard hosting and edge delivery | Cloudflare Workers | `apps/web` (Next.js via OpenNext) |
| API hosting | Render | `apps/api` (NestJS Docker service) |
| Relational database | Neon | PostgreSQL / Prisma |
| Queue and cache | Upstash | Redis-compatible endpoint / BullMQ |
| Transactional email | Resend | Existing `EmailService` |
| Source control and CI | GitHub | Monorepo, pull requests, checks |

The API connects to Neon and Upstash using externally supplied connection URLs. The dashboard calls the API through the server-side `HOOKD_API_ORIGIN` setting. Resend is optional until email delivery is configured.

## Zero-cost launch mode

The initial configuration is deliberately limited to free-tier resources and does not create or activate any paid resources.

Render's current free compute supports web services, static sites, Postgres and Key Value. It does **not** offer free background-worker or cron-job instances. A free web service also spins down after 15 minutes without inbound traffic and can take about a minute to start again. Free Render Postgres expires after 30 days, so it is not the selected database.

Accordingly:

- Run the NestJS API as a Render Free web service for development, preview and early validation only.
- Keep the notification outbox poller inside the API process in this zero-cost mode. It will pause whenever the free web service sleeps and resume when the API wakes; notification delivery is therefore best-effort and may be delayed.
- Do not create a separate Render background worker unless the owner explicitly approves its paid compute cost.
- Use Neon for durable PostgreSQL rather than Render's expiring free Postgres.
- Use Upstash for Redis rather than Render Key Value, subject to the selected Upstash plan's limits.
- Keep upload/media processing disabled. Do not configure object storage or paid AI keys for the initial YouTube-first launch.
- Keep Resend unconfigured until a verified sending domain and API key are available.

This is a no-cost validation mode, **not a production availability promise**. Before a public production launch, review the actual free-tier quotas and service behaviour again. If continuous notification processing is required, move the notification poller to a separately approved always-on worker or an approved alternative.

## API service configuration

The Render Blueprint in `render.yaml` describes only the API web service. It has automatic deploys disabled and uses the existing API Dockerfile. It expects these values to be supplied through Render's environment settings:

- `DATABASE_URL`: Neon PostgreSQL connection string.
- `REDIS_URL`: Upstash Redis TLS connection string.
- `JWT_ACCESS_SECRET`: unique random secret of at least 32 characters.
- `CORS_ORIGINS`: exact dashboard and approved extension origins.
- `APP_WEB_URL`: dashboard origin.

Never commit real secrets. Do not use a public database or Redis endpoint without TLS and provider access controls.

The API's liveness endpoint is `/api/v1/health`; readiness is `/api/v1/health/ready` and checks PostgreSQL and Redis. Render should use liveness for its process health check so an external datastore outage does not cause a restart loop.

## Data, privacy and cost controls

- PostgreSQL is the source of truth. Use Prisma migrations; do not reset or replace an existing database during deployment.
- Redis is a queue/cache dependency, not the source of truth. Queue retention and eviction settings must not silently discard jobs.
- Do not store source videos for the initial launch. Upload/media workers remain disabled.
- Do not configure paid AI integrations or object storage until the product owner explicitly approves the feature and its cost.
- Store secrets only in provider secret settings. Never put secrets in GitHub files, client-side variables or build logs.
- Do not add a payment method, upgrade a plan, enable metered billing or create paid resources without explicit approval.
- Keep deployments manual until the branch, build, environment variables and rollback procedure have been reviewed.

## Deployment sequence

1. Validate this branch and its configuration without creating cloud resources.
2. Create/verify Neon and Upstash accounts and obtain their free-tier connection details without enabling paid add-ons.
3. Configure the Render API service from `render.yaml`; review the plan before applying it.
4. Configure the Cloudflare Worker with `HOOKD_API_ORIGIN` pointing to the Render API.
5. Configure Resend only after email-domain verification.
6. Run health, authentication, database migration, queue connectivity and browser checks.
7. Promote to production only after the owner reviews the service plans, limits, secrets and deployment result.

## Official platform references

- Render free instances: https://render.com/docs/free
- Render compute plans: https://render.com/docs/compute-plans
- Render service types: https://render.com/docs/service-types
- Cloudflare dashboard deployment: [apps/web/DEPLOYMENT.md](../../apps/web/DEPLOYMENT.md)
