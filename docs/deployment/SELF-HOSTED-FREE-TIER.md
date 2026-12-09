# Hookd self-hosted staging deployment (free-tier target)

This is the provider-neutral Docker Compose deployment for the current Hookd monorepo. It provides an alternative to upgrading Railway while retaining the Railway runbook as an optional provider-specific reference.

## Why this deployment shape

The current repository contains a Next.js web app, a NestJS API, and a BullMQ worker entry point built from the API application. The worker runs FFmpeg/FFprobe for authorized upload analysis. These are ordinary Node.js container workloads; the API and media worker need a real container host and cannot simply be moved to a static-site host or a Cloudflare Worker without a runtime migration.

For the first no-subscription staging environment, run the existing containers together on one Linux VM using Docker Compose:

- Caddy: HTTPS termination and reverse proxy.
- Next.js web: private container, exposed through Caddy.
- NestJS API: private container, exposed on a separate API subdomain.
- BullMQ worker: dedicated process from the same API image.
- PostgreSQL 16 with pgvector: persistent local volume.
- Redis 7: persistent AOF volume for BullMQ.

The database and Redis are not exposed to the public internet. No Railway upgrade is required. Cloudflare can optionally manage DNS, and an S3-compatible provider such as Cloudflare R2 can be used for media objects.

## Free VM candidate

Oracle Cloud Infrastructure (OCI) Always Free is the best-fit candidate found for a single-VM Docker deployment:

- Up to 2 Ampere A1 OCPUs and 12 GB RAM total per Always Free tenancy (current documented allowance).
- Up to 200 GB Always Free block volume storage.
- Always Free compute must be provisioned in the account's home region.
- Capacity is not guaranteed; OCI may report that the selected shape is out of host capacity.
- OCI can reclaim an Always Free VM if it remains below its documented CPU, network and (for A1) memory utilization thresholds over a seven-day period.
- OCI signup requires a credit/debit card for identity verification and may place a temporary authorization hold. Do not upgrade to Pay As You Go or provision resources that are not explicitly marked Always Free.

Official references:
- https://www.oracle.com/cloud/free/
- https://docs.oracle.com/en-us/iaas/Content/FreeTier/freetier_topic-Always_Free_Resources.htm

If card verification is not acceptable or the Always Free shape is unavailable in the home region, do not create paid resources. Keep the Compose deployment provider-neutral and select another free VM option before provisioning.

## External requirements

1. A Linux VM with Docker Engine and the Docker Compose plugin.
2. A DNS hostname for the web app and its api subdomain. A free DNS hostname may be used for staging. Both A records must point to the VM public IP.
3. TCP ports 80 and 443 open to the VM. Caddy obtains and renews TLS certificates automatically.
4. A strong URL-safe PostgreSQL password and a unique JWT secret.
5. Google OAuth credentials and the YouTube API key when YouTube integrations are enabled.
6. S3-compatible object storage credentials when upload storage is enabled. Configure the bucket CORS rules for the exact web/extension origins and use the provider's public HTTPS endpoint for presigned browser uploads.

The Compose stack stores Postgres, Redis and Caddy state on persistent Docker volumes. Keep a separate off-VM copy of database backups. A VM disk is not a backup strategy.

## Configure the VM

Install Docker Engine and the Compose plugin using the official instructions for the VM's Linux distribution. Then:

```sh
git clone https://github.com/kiggundu256/Hookd.git
cd Hookd
git checkout develop
cp .env.production.example .env.production
```

Edit .env.production:

- Set HOOKD_DOMAIN to the web hostname.
- Set CORS_ORIGINS to the exact web origin.
- Set GOOGLE_REDIRECT_URI to https://api.<your-domain>/api/v1/youtube/oauth/callback.
- Add the exact Chrome extension origin to CORS_ORIGINS after the extension ID is known if the extension calls the API directly.
- Replace the PostgreSQL password and JWT secret with unique random values. Keep the PostgreSQL password URL-safe (letters, numbers, underscore and hyphen) because it is embedded in DATABASE_URL.
- Add OAuth, YouTube and S3-compatible storage credentials only when those integrations are ready.

Never commit .env.production, paste secrets into GitHub issues, or put server credentials in frontend build variables.

Validate before starting:

```sh
chmod +x scripts/deploy/*.sh
scripts/deploy/check-production.sh
```

## DNS and firewall

Create these DNS A records, both pointing to the VM public IP:

- your-domain -> VM public IP
- api.your-domain -> VM public IP

Allow inbound TCP 80 and 443. Do not open PostgreSQL (5432) or Redis (6379) to the public internet. Caddy needs the hostnames to resolve publicly before it can issue certificates.

## Start and verify

```sh
docker compose --env-file .env.production -f infrastructure/docker/docker-compose.production.yml up -d --build
docker compose --env-file .env.production -f infrastructure/docker/docker-compose.production.yml ps
docker compose --env-file .env.production -f infrastructure/docker/docker-compose.production.yml logs -f api worker web caddy
```

Verify:

- https://your-domain loads the dashboard.
- https://api.your-domain/api/v1/health returns the API liveness response.
- https://api.your-domain/api/v1/health/ready returns readiness only after PostgreSQL is reachable.
- API and worker logs show successful Redis connections and no repeated queue failures.
- Registration, login, workspace creation, YouTube OAuth, creator discovery, dashboard requests and authorized upload flows are tested before inviting beta users.

The API container runs Prisma migrations before starting. The worker waits for API readiness and uses the same database and Redis services. The worker is a separate process; it is not silently disabled just because the API is healthy.

## Backups and recovery

Create a database backup:

```sh
scripts/deploy/backup-postgres.sh
```

Restore only after taking a current backup and confirming the target database can be replaced:

```sh
scripts/deploy/restore-postgres.sh backups/hookd-db-YYYYMMDDTHHMMSSZ.dump
```

Copy backups off the VM regularly. The script retains the latest seven days of local dump files; it does not provide off-site backup or point-in-time recovery.

## Cost and capability guardrails

- The VM target is $0 only while all resources remain within OCI Always Free allowances. Always Free availability is not guaranteed.
- The Compose stack itself does not create paid cloud resources.
- Optional object storage, email delivery, OAuth, AI APIs, domain registration and network egress may have separate limits or charges. Keep optional paid integrations disabled until explicitly approved.
- Free hosting is appropriate for development and a small controlled beta, not a promise of production-grade uptime or unlimited video processing.
- Monitor VM utilization, storage, database size, Redis memory, logs and backup freshness. Do not scale beyond Always Free limits without an explicit cost decision.
