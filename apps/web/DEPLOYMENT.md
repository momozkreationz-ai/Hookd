# Hookd dashboard — Cloudflare deployment

## Target

Deploy only the Next.js dashboard in `apps/web` to Cloudflare Workers. The API remains a separate service and is reached through the server-side `HOOKD_API_ORIGIN` rewrite. This is a Worker deployment, not a Pages static export.

## Cloudflare Workers Builds settings

- Repository: `momozkreationz-ai/Hookd`
- Root directory: `apps/web`
- Build command: `pnpm run build:cloudflare`
- Deploy command: `pnpm exec wrangler deploy`
- Production branch: `develop` after this deployment branch has been reviewed and merged.

Use pnpm for the monorepo. If Cloudflare exposes a custom install-command field, use `pnpm install --no-frozen-lockfile` until the workspace lockfile has been regenerated with the added adapter dependencies. Do not use `npx wrangler deploy` as the only build/deploy command: OpenNext must first generate the Worker bundle.

## Environment

Set `HOOKD_API_ORIGIN` as a server-side Worker environment variable to the API's HTTPS origin. Do not expose private API credentials through `NEXT_PUBLIC_*` variables. No R2 bucket, database, or paid Cloudflare add-on is required for this initial dashboard deployment.

## Local validation

From the repository root:

```bash
pnpm install
pnpm --filter @hookd/web typecheck
pnpm --filter @hookd/web build:cloudflare
pnpm --filter @hookd/web exec wrangler deploy --dry-run
```

Do not deploy production until the build and dry-run complete successfully and the API origin has been configured.
