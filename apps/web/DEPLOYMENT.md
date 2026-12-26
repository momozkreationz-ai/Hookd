# Hookd dashboard — Cloudflare deployment

## Target

Deploy only the Next.js dashboard in `apps/web` to Cloudflare Workers. The NestJS API is a separate Render web service and is reached through the server-side `HOOKD_API_ORIGIN` rewrite. This is a Worker deployment, not a Pages static export.

## Cloudflare Workers Builds settings

- Repository: `momozkreationz-ai/Hookd`
- Root directory: `apps/web`
- Node.js version: `22.19.0` or newer (set `NODE_VERSION=22.19.0` if Cloudflare does not detect `.node-version`)
- Build command: `pnpm run build:cloudflare`
- Deploy command: `pnpm exec wrangler deploy`
- Production branch: `develop` after the hosting changes have been reviewed and merged through a pull request.

Use pnpm for the monorepo. The workspace lockfile is committed and includes the OpenNext adapter and Wrangler dependencies. Do not use `npx wrangler deploy` as the only build/deploy command: OpenNext must first generate the Worker bundle.

## API queue dependency note

The API uses BullMQ v6 with an explicit ioredis peer dependency. This avoids the vulnerable cron-parser v4 dependency bundled by the previous BullMQ v5 line. The API code must not use BullMQ v5 legacy repeatable-job APIs; recurring jobs must use Job Schedulers.

## Environment

Set `HOOKD_API_ORIGIN` as a server-side Worker environment variable to the API's HTTPS origin. Do not expose private API credentials through `NEXT_PUBLIC_*` variables. No R2 bucket, database, or paid Cloudflare add-on is required for this initial dashboard deployment.

## Local validation

From the repository root:

```bash
pnpm install --frozen-lockfile
pnpm --filter @hookd/web typecheck
pnpm --filter @hookd/web build:cloudflare
pnpm --filter @hookd/web exec wrangler deploy --dry-run
```

Do not deploy production until the build and dry-run complete successfully and the API origin has been configured.


## API dependency

Set `HOOKD_API_ORIGIN` to the HTTPS origin of the Render API service after its health check succeeds. The Render API Blueprint is at the repository root in `render.yaml`. Its automatic deploy trigger is disabled; do not enable or apply it until its free plan, environment values and deployment diff have been reviewed. The free Render API may sleep after inactivity, so the first dashboard request after a sleep can be delayed.
