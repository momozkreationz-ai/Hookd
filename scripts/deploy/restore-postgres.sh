#!/usr/bin/env bash
set -euo pipefail
ROOT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")/../.." && pwd)"
cd "$ROOT_DIR"
backup_file="${1:-}"
if [[ -z "$backup_file" || ! -f "$backup_file" ]]; then
  echo "Usage: scripts/deploy/restore-postgres.sh path/to/backup.dump"; exit 1
fi
if [[ ! -f .env.production ]]; then echo "Missing .env.production."; exit 1; fi
set -a
source .env.production
set +a
echo "WARNING: this replaces objects in the Hookd database with the selected backup."
read -r -p "Type RESTORE to continue: " confirmation
if [[ "$confirmation" != "RESTORE" ]]; then echo "Restore cancelled."; exit 1; fi
docker compose --env-file .env.production -f infrastructure/docker/docker-compose.production.yml exec -T db \
  pg_restore --exit-on-error -U "$POSTGRES_USER" -d "$POSTGRES_DB" --clean --if-exists --no-owner < "$backup_file"
echo "Restore completed. Restart API and worker services after verifying the database."
