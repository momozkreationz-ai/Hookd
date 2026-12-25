# Hookd Web

Next.js creator intelligence dashboard for the Hookd API.

## Local development

1. Install the monorepo dependencies from the repository root with pnpm.
2. Configure `HOOKD_API_ORIGIN` to the API origin, for example `http://localhost:3000` when the API listens on that port.
3. Start the API and run `pnpm --filter @hookd/web dev`.
4. Open the local Next.js development URL and sign in or create an account.

The app proxies same-origin `/api/*` requests to the API's `/api/v1/*` routes. Access tokens remain in application memory only. Page reloads request a fresh access token using the API's HttpOnly refresh cookie; the refresh token is never exposed to browser JavaScript.

## Deployment

The dashboard is deployed as a Cloudflare Worker using the OpenNext Cloudflare adapter. It is not a static export.

For Cloudflare Workers Builds, use the repository root's `apps/web` as the root directory. Use pnpm and install the workspace dependencies from that directory. Build with `pnpm run build:cloudflare`; deploy the generated Worker with `pnpm exec wrangler deploy`. The OpenNext build must run before Wrangler deploys, because it creates `.open-next/worker.js` and `.open-next/assets`.

Set `HOOKD_API_ORIGIN` to the deployed API origin as a server-side environment variable. Do not put API keys or YouTube credentials in browser environment variables. Configure `OPENAI_API_KEY` and `HOOKD_ASSISTANT_MODEL` only on the API service to enable the workspace assistant.

The first release includes channel overview, discovery workflows, saved workspace items, evidence-grounded assistant, workspace reports, and team invitations/member visibility. Dashboard records are tenant-scoped by the authenticated workspace membership.
