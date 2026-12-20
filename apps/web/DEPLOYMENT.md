# Cloudflare Workers deployment

This application is the Hookd dashboard in \`apps/web\`. Deploy it as a **Cloudflare Worker**, not as a Cloudflare Pages static-site project.

## Git integration settings

- Repository: \`momozkreationz-ai/Hookd\`
- Production branch: \`main\` (after the deployment-readiness pull request is merged)
- Root directory: \`apps/web\`
- Build command: \`npm run build:cloudflare\`
- Deploy command: \`npm run deploy:cloudflare\`
- Build system: Cloudflare Workers Builds

The build command runs the OpenNext Cloudflare adapter build. The deploy command publishes the generated Worker using the Wrangler configuration in this directory.

## Environment variables

Set \`NEXT_PUBLIC_API_URL\` in the Worker build environment to the HTTPS origin of the separately deployed Hookd API, for example \`https://api.example.com\`. Do not use the example value literally. The API must allow requests from the dashboard origin and support credentialed CORS because the dashboard sends credentials.

No API secrets belong in \`NEXT_PUBLIC_*\` variables; those values are exposed to browser code.

## Validation

Before promoting to production, confirm the Cloudflare build completes and the Worker serves the dashboard. Then configure the real API origin and verify sign-in, workspace loading, and dashboard API calls. The dashboard deployment does not itself deploy the API, database, queues, or Chrome extension.
