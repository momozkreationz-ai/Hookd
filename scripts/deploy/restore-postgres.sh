#!/usr/bin/env bash
set -euo pipefail
ROOT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")/../.." && pwd)"
cd "$ROOT_DIR"
backup_file="${1:-}"
if [[ -z "$backup_file" || ! -f "$backup_file" ]]; then
  echo "Usage: scripts/deploy/restore-postgres.sh path/to/backup.dump" >&2
  exit 1
fi
checksum_file="${backup_file}.sha256"
if [[ ! -f "$checksum_file" ]]; then
  echo "Restore refused: matching SHA-256 checksum file is required." >&2
  exit 1
fi
if ! (cd "$(dirname "$backup_file")" && sha256sum --check --status "$(basename "$checksum_file")"); then
  echo "Restore refused: backup checksum verification failed." >&2
  exit 1
fi
if [[ ! -f .env.production ]]; then
  echo "Missing .env.production." >&2
  exit 1
fi
# Validate the custom-format archive before the operator confirms a destructive restore.
docker compose --env-file .env.production -f infrastructure/docker/docker-compose.production.yml exec -T db \
  pg_restore --list < "$backup_file" > /dev/null
set -a
source .env.production
set +a
echo "WARNING: this replaces objects in the Hookd database with the selected backup."
echo "Checksum verified: $checksum_file"
read -r -p "Type RESTORE to continue: " confirmation
if [[ "$confirmation" != "RESTORE" ]]; then
  echo "Restore cancelled."
  exit 1
fi
docker compose --env-file .env.production -f infrastructure/docker/docker-compose.production.yml exec -T db \
  pg_restore --exit-on-error -U "$POSTGRES_USER" -d "$POSTGRES_DB" --clean --if-exists --no-owner < "$backup_file"
echo "Restore command completed. Verify application data and health before reopening traffic."
echo "Restart API and worker services only after verifying the restored database."
