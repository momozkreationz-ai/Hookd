#!/usr/bin/env bash
set -euo pipefail

ROOT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")/../.." && pwd)"
cd "$ROOT_DIR"
COMPOSE=(docker compose --env-file .env.production -f infrastructure/docker/docker-compose.production.yml)

usage() {
  cat <<'USAGE'
Usage:
  scripts/deploy/deploy-production.sh --dry-run
  scripts/deploy/deploy-production.sh --apply

--dry-run validates production configuration and prints the deployment plan.
--apply requires an interactive terminal and an explicit DEPLOY confirmation.
USAGE
}

mode="${1:-}"
case "$mode" in
  --dry-run|--apply) ;;
  *) usage >&2; exit 2 ;;
esac

if [[ ! -f .env.production ]]; then
  echo "Missing .env.production; deployment is refused." >&2
  exit 1
fi

# This validates required production values and the complete Compose configuration.
bash scripts/deploy/check-production.sh

if [[ "$mode" == "--dry-run" ]]; then
  cat <<'PLAN'
Dry run only. No containers, images, databases or cloud resources were changed.
If explicitly approved later, the apply operation will:
  1. Require the existing database service to be running.
  2. Create and verify a private PostgreSQL backup and SHA-256 manifest.
  3. Build the API, worker and web images.
  4. Recreate the Compose services.
  5. Check database, Redis, API readiness, web, worker and Caddy.
No automatic database restore is attempted if deployment or health checks fail.
PLAN
  exit 0
fi

if [[ ! -t 0 ]]; then
  echo "Apply requires an interactive terminal; non-interactive deployment is refused." >&2
  exit 1
fi

echo "This operation changes the running Hookd environment and may apply database migrations."
echo "A verified database backup will be created first. Automatic rollback is not attempted."
read -r -p "Type DEPLOY to continue: " confirmation
if [[ "$confirmation" != "DEPLOY" ]]; then
  echo "Deployment cancelled."
  exit 1
fi

set -a
source .env.production
set +a

if ! "${COMPOSE[@]}" ps --status running --services | grep -Fxq db; then
  echo "The existing database service must be running before deployment." >&2
  exit 1
fi

bash scripts/deploy/backup-postgres.sh
backup_file="$(find backups -maxdepth 1 -type f -name 'hookd-db-*.dump' -printf '%T@ %p\n' | sort -nr | head -n 1 | cut -d' ' -f2-)"
if [[ -z "$backup_file" || ! -s "$backup_file" || ! -f "${backup_file}.sha256" ]]; then
  echo "A verified backup and checksum manifest were not found; deployment is refused." >&2
  exit 1
fi
if ! (cd "$(dirname "$backup_file")" && sha256sum --check --status "$(basename "${backup_file}.sha256")"); then
  echo "The new backup checksum did not verify; deployment is refused." >&2
  exit 1
fi

echo "Building production images..."
"${COMPOSE[@]}" build api worker web

echo "Applying the Compose release..."
"${COMPOSE[@]}" up -d --remove-orphans

health_check() {
  "${COMPOSE[@]}" exec -T db pg_isready -U "$POSTGRES_USER" -d "$POSTGRES_DB" >/dev/null 2>&1 &&
  [[ "$("${COMPOSE[@]}" exec -T redis redis-cli ping 2>/dev/null | tr -d '\r')" == "PONG" ]] &&
  "${COMPOSE[@]}" exec -T api node -e "fetch('http://127.0.0.1:3000/api/v1/health/ready').then(r=>process.exit(r.ok?0:1)).catch(()=>process.exit(1))" >/dev/null 2>&1 &&
  "${COMPOSE[@]}" exec -T web node -e "fetch('http://127.0.0.1:3001/').then(r=>process.exit(r.ok?0:1)).catch(()=>process.exit(1))" >/dev/null 2>&1 &&
  "${COMPOSE[@]}" ps --status running --services | grep -Fxq worker &&
  "${COMPOSE[@]}" ps --status running --services | grep -Fxq caddy
}

attempt=1
max_attempts=30
until health_check; do
  if [[ "$attempt" -ge "$max_attempts" ]]; then
    echo "Release health checks did not pass after $max_attempts attempts." >&2
    echo "The pre-deployment backup is: $backup_file" >&2
    echo "No automatic restore was performed. Keep traffic restricted and follow the documented recovery procedure." >&2
    exit 1
  fi
  echo "Waiting for release health checks ($attempt/$max_attempts)..."
  sleep 10
  attempt=$((attempt + 1))
done

echo "Deployment health checks passed."
echo "Verified pre-deployment backup: $backup_file"
echo "Verify the public HTTPS endpoints and perform the release smoke tests before opening beta access."
