# Hookd production deployment (Railway)

## Services

Deploy from the repository root so the pnpm workspace and shared root configuration remain visible.

| Railway service | Dockerfile | Runtime command | Health |
| --- | --- | --- | --- |
| `api` | `apps/api/Dockerfile` | `node dist/main.js` | `/api/v1/health/ready` |
| `worker` | `apps/api/Dockerfile` | `node dist/worker.js` | No HTTP health check; one replica |
| `web` | `apps/web/Dockerfile` | `node apps/web/server.js` | `/` |

The API image includes the Prisma schema and migration history. Configure the API's pre-deploy command as:

```sh
./node_modules/.bin/prisma migrate deploy --schema=prisma/schema.prisma
```

The migration command must run only on the API service, never on the worker or web service. Keep the API and worker in the same Railway environment and connect both to the same PostgreSQL and Redis services.

## Required API variables

- `DATABASE_URL=${{Postgres.DATABASE_URL}}`
- `REDIS_URL=${{Redis.REDIS_URL}}`
- `NODE_ENV=production`
- `PORT=3000`
- `JWT_ACCESS_SECRET`: unique random secret, at least 32 characters
- `CORS_ORIGINS`: exact public web origin, and any separately authorized extension origins that call the API
- `APP_WEB_URL`: public web origin
- `GOOGLE_CLIENT_ID`, `GOOGLE_CLIENT_SECRET`
- `GOOGLE_REDIRECT_URI`: `https://<api-domain>/api/v1/youtube/oauth/callback`
- `YOUTUBE_TOKEN_ENCRYPTION_KEY`: unique encryption key as required by the application
- `YOUTUBE_API_KEY`

Optional, but required for the associated features:
- `OBJECT_STORAGE_ENDPOINT`, `OBJECT_STORAGE_REGION`, `OBJECT_STORAGE_BUCKET`, `OBJECT_STORAGE_ACCESS_KEY_ID`, `OBJECT_STORAGE_SECRET_ACCESS_KEY`, `OBJECT_STORAGE_PUBLIC_BASE_URL` for S3-compatible media storage
- `OPENAI_API_KEY` for semantic embeddings and the workspace assistant
- `RESEND_API_KEY`, `EMAIL_FROM` for transactional email

Do not commit secrets or expose them as Next.js public variables.

## Worker variables

Use the same database, Redis and YouTube credentials as the API. Set:
- `UPLOAD_WORKER_ENABLED=true`
- `UPLOAD_WORKER_CONCURRENCY=1`
- `NODE_ENV=production`

Do not run multiple migration commands from the worker.

## Web variables

- `HOOKD_API_ORIGIN=http://api.railway.internal:3000` (use the actual private endpoint configured on the API service; this is consumed during the Next.js build as well as runtime)
- `NODE_ENV=production`
- `PORT=3001`

## Deployment order and verification

1. Provision PostgreSQL and Redis in the production environment.
2. Set service variables and configure the API private endpoint as `api`.
3. Deploy API; confirm the migration pre-deploy command succeeds and `/api/v1/health/ready` returns HTTP 200.
4. Generate the API public domain and configure the Google OAuth redirect URI to match it exactly.
5. Deploy worker and confirm it starts without repeated queue/database errors.
6. Deploy web with the API private origin and verify registration, login, workspace creation and dashboard API proxy.
7. Verify YouTube OAuth, channel sync, creator discovery, saved items, reports, uploads and multipart resume.
8. Configure S3-compatible bucket CORS for the exact Chrome extension origin before validating extension uploads.

Production launch is not complete until the required OAuth, email and object-storage credentials are supplied and end-to-end checks pass. The API and worker can start without optional AI or email integrations, but the corresponding features remain unavailable until configured.
