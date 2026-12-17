# Hookd deployment on Google Cloud Platform

This is the deployment runbook for Hookd's agreed hosting provider: **Google Cloud Platform (GCP)**. The current deployment uses the repository's existing Docker Compose production stack on a Linux Compute Engine virtual machine. It does not require a Kubernetes migration.

## Deployment architecture

Run these containers on one Compute Engine VM for the first controlled staging/beta environment:

- Caddy: public HTTPS reverse proxy for the web app and API subdomain.
- Next.js web dashboard: private container on port 3001.
- NestJS API: private container on port 3000.
- BullMQ upload worker: separate process using the API image; FFmpeg/FFprobe are required for video analysis.
- PostgreSQL 16 with pgvector: persistent Docker volume.
- Redis 7: private network and persistent append-only file storage.

PostgreSQL and Redis must never be exposed to the public internet. The production Compose file is `infrastructure/docker/docker-compose.production.yml`; the deployment workflow validates its configuration and builds the API, worker and web images. That workflow is CI validation, not a live cloud deployment.

## Important free-tier and capacity facts

Google Cloud's current Compute Engine Free Tier is limited to one non-preemptible `e2-micro` VM in one of three US regions (`us-west1`, `us-central1`, or `us-east1`), 30 GB-months of standard persistent disk, and 1 GB/month of qualifying outbound transfer from North America. An `e2-micro` has only 1 GB RAM. This is **not sufficient for Hookd's complete stack**, especially PostgreSQL, the web app, the API, Redis and FFmpeg video processing running together.

Google Cloud's Free Trial currently provides $300 credit for 90 days. A Free Trial account is not billed during the trial, but resources are stopped if the trial ends or credit is exhausted without upgrading. Upgrading to a paid billing account changes the billing risk and can result in charges beyond credits and Free Tier limits.

**Do not select the e2-micro and call it a production host. Do not upgrade the billing account or create resources outside the trial/Free Tier without the owner's explicit approval.** A practical single-VM starting point for a controlled Hookd staging environment is an 8 GB RAM class VM (for example, `e2-standard-2`), subject to checking the live estimate and available trial credit before creation. This is a paid-usage machine type unless fully covered by trial credit; it is not an always-free entitlement.

Official references:
- Google Cloud Free Program and trial terms: https://cloud.google.com/free
- Free Tier usage limits: https://docs.cloud.google.com/free/docs/free-cloud-features
- Compute Engine machine families: https://docs.cloud.google.com/compute/docs/general-purpose-machines
- Compute Engine pricing: https://cloud.google.com/compute/pricing
- Cloud Billing budgets: https://cloud.google.com/billing/docs/how-to/budgets

## Cost and billing safety gates

Before provisioning:

1. Confirm that the Google Cloud project is linked to a **Free Trial** billing account, not a paid billing account.
2. Confirm the remaining credit and expiry date in Cloud Billing.
3. Estimate the VM, boot disk, external IPv4 address, network egress, snapshots and any storage services in the Google Cloud Pricing Calculator.
4. Create a small budget with email alerts at 50%, 75% and 90% of the agreed limit. A budget alert is monitoring only; it does not cap spending or automatically stop resources.
5. Keep the paid-account **Activate/Upgrade** action untouched. Do not enable paid billing to keep services running after the trial.
6. Do not provision the VM until the owner has reviewed and explicitly approved the selected machine, region, disk and expected credit consumption.

If the account is not yet verified or does not show an active Free Trial billing account, stop at this point. Repository preparation can continue without cloud resources.

## Compute Engine VM requirements

For a single-VM staging/beta deployment, confirm these settings against the current estimate before creating the instance:

- Linux image supported by Docker Engine (Ubuntu LTS is a straightforward choice).
- At least 8 GB RAM for the complete initial stack; video worker concurrency should start at 1.
- Boot disk sized for the operating system, Docker images, logs and temporary video processing. Keep PostgreSQL data and backups under explicit disk monitoring.
- A reserved external IPv4 address only if its current pricing is understood and approved. Avoid leaving unattached addresses allocated.
- Firewall ingress limited to TCP 80 and 443 from the internet; SSH should be restricted to the owner's trusted IP range or use Google Cloud OS Login/IAP where configured.
- A service account with only the permissions needed by the deployed workload. Do not download or commit service-account key files.
- Region selected by comparing price, available machine types, network latency to the target audience and current quota. Do not assume the Free Tier US regions are suitable or free for a larger VM.

Do not expose TCP 5432 (PostgreSQL), 6379 (Redis), or internal application ports 3000/3001 publicly.

## DNS, TLS and application configuration

1. Choose a domain or staging hostname and configure two DNS A records to the VM's external IP:
   - `<your-domain>` for the web dashboard.
   - `api.<your-domain>` for the API.
2. Set `HOOKD_DOMAIN` to the web hostname.
3. Set `CORS_ORIGINS` to the exact trusted web origin and, only if required, the exact Chrome extension origin.
4. Set `GOOGLE_REDIRECT_URI` to `https://api.<your-domain>/api/v1/youtube/oauth/callback`.
5. Generate unique high-entropy PostgreSQL and JWT secrets. The PostgreSQL password must remain URL-safe because it is embedded in `DATABASE_URL`.
6. Keep `.env.production` on the VM only, restrict its permissions, and never commit it or place secrets in frontend build arguments.
7. Configure Google OAuth's authorized redirect URI and authorized origins to match the deployed hostnames exactly.

Caddy obtains and renews TLS certificates after DNS resolves to the VM and ports 80/443 are reachable.

## Media storage gate

Hookd's upload intelligence needs private object storage for source videos and derived assets. The Compose file does not provision object storage. The current `StorageService` uses the AWS SDK for JavaScript v3 (`S3Client`) for signed single-part uploads, multipart uploads, object metadata checks, private reads, deletes and worker downloads.

Google Cloud Storage supports an S3 interoperability path through its XML API. Google documents using the endpoint `https://storage.googleapis.com`, Cloud Storage HMAC credentials, and AWS-compatible multipart uploads. The current adapter is therefore a plausible fit without replacing its storage implementation, but **live compatibility is not yet verified**. Do not enable cloud uploads until the integration checks below pass.

Expected configuration for a dedicated Cloud Storage bucket:
- `OBJECT_STORAGE_ENDPOINT=https://storage.googleapis.com`
- `OBJECT_STORAGE_REGION=auto` (the documented S3 interoperability example uses `auto`; verify signing against the selected SDK version).
- `OBJECT_STORAGE_BUCKET` set to the private bucket name.
- `OBJECT_STORAGE_ACCESS_KEY_ID` and `OBJECT_STORAGE_SECRET_ACCESS_KEY` set to a Cloud Storage HMAC access ID and secret created for a dedicated, least-privilege service account. These are not ordinary service-account JSON keys.
- Keep `OBJECT_STORAGE_PUBLIC_BASE_URL` unset unless a separately reviewed feature requires it; private reads should continue to use short-lived signed URLs.

Before enabling uploads in the cloud:
- Verify the AWS SDK's path style, signing region, signed PUT headers and generated URLs against the Cloud Storage XML API using the dedicated HMAC credentials.
- Exercise create multipart upload, part signing/upload, list parts, complete, abort, HEAD metadata verification, GET signed read and DELETE. Confirm browser CORS for the exact web origin and required headers, especially `Content-Type` and multipart `ETag` response exposure.
- Verify the 16 MiB part size against Cloud Storage multipart constraints and test the full 2 GB maximum using a controlled non-sensitive test object before enabling the feature for users.
- Configure a lifecycle rule to remove abandoned multipart uploads and enforce the application's source-video and derived-asset retention policy. Verify actual deletion.
- Use a private bucket and least-privilege HMAC credentials; keep credentials only in the VM's protected environment or a secret manager. Rotate credentials safely.
- Keep upload/AI analysis disabled until storage, retention and user-consent paths pass end-to-end tests.
- Do not store video uploads on the VM boot disk as a substitute for object storage.

Official compatibility references:
- Cloud Storage S3 interoperability: https://docs.cloud.google.com/storage/docs/interoperability
- Cloud Storage HMAC keys: https://docs.cloud.google.com/storage/docs/authentication/hmackeys
- XML API multipart uploads: https://docs.cloud.google.com/storage/docs/multipart-uploads
- Cloud Storage signed URLs: https://docs.cloud.google.com/storage/docs/access-control/signed-urls

## Prepare and deploy

On the VM, install Docker Engine and the Docker Compose plugin from the official instructions for its Linux distribution. Then:

```sh
git clone https://github.com/momozkreationz-ai/Hookd.git
cd Hookd
git checkout develop
cp .env.production.example .env.production
chmod 600 .env.production
```

Fill in the required production values without copying secrets into GitHub. Then validate:

```sh
chmod +x scripts/deploy/*.sh
scripts/deploy/check-production.sh
```

The repository now provides a controlled deployment command. First run its read-only preflight:

```sh
bash scripts/deploy/deploy-production.sh --dry-run
```

The dry run validates the production environment and Docker Compose configuration, then prints the planned operations. It does not build images, start containers, change databases or contact Google Cloud.

Only after the billing, VM, DNS, secrets and media-storage gates have been approved and configured should an operator deliberately run:

```sh
bash scripts/deploy/deploy-production.sh --apply
```

Apply mode requires an interactive terminal and the exact confirmation `DEPLOY`. It verifies that the existing database is running, creates a PostgreSQL custom-format backup, verifies its SHA-256 checksum, builds the API/worker/web images, applies the Compose release, and waits for database, Redis, API readiness, web, worker and Caddy checks. It stops if the pre-deployment backup or checksum cannot be verified.

The API container applies Prisma migrations during startup. The deployment command does **not** automatically restore a database or claim a safe automatic rollback if a migration or health check fails. Keep public traffic restricted, retain the pre-deployment backup, inspect logs and follow the recovery procedure only after assessing migration compatibility. A database restore is destructive and must be an explicit operator decision. Start with upload worker concurrency 1.

## Verification and release gate

Verify all of the following before inviting beta users:

- `https://<your-domain>` loads the dashboard with valid TLS.
- `https://api.<your-domain>/api/v1/health` returns the liveness response.
- `https://api.<your-domain>/api/v1/health/ready` reports readiness only when PostgreSQL is reachable.
- API and worker logs show successful database and Redis connections without repeated queue failures.
- Registration, login, workspace role enforcement and session handling work.
- YouTube OAuth completes with the exact production redirect URI.
- Creator discovery and dashboard requests work against the deployed API.
- Upload consent, private upload, resumable multipart completion, analysis processing, cancellation and retention are tested with a non-sensitive test video.
- PostgreSQL and Redis remain inaccessible from the public internet.
- Backups can be created and restored in a separate test database before relying on them.

A successful Docker build or GitHub Actions run is not proof of a live deployment or end-to-end production readiness.

## Backups and operations

Use the repository's backup script:

```sh
scripts/deploy/backup-postgres.sh
```

Keep encrypted backups off the VM. A local Docker volume is not a backup. Test restores periodically and document recovery time and data-loss expectations. Monitor disk space, memory, CPU, worker queue depth, logs, database size and remaining trial credit.

## Shutdown and trial expiry

If the trial credit is close to exhaustion or the trial expiry is approaching, stop the VM and any billable resources before the trial closes unless the owner explicitly approves a paid-billing decision. Do not click Activate/Upgrade as an automatic continuity fix. Export and verify database backups and required object data before stopping resources; Google documents that trial resources can be stopped and later deleted after the grace period.
