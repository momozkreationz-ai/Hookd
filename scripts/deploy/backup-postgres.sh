#!/usr/bin/env bash
set -euo pipefail
ROOT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")/../.." && pwd)"
cd "$ROOT_DIR"

if [[ ! -f .env.production ]]; then
  echo "Missing .env.production." >&2
  exit 1
fi

mkdir -p backups
chmod 700 backups
umask 077

timestamp="$(date -u +%Y%m%dT%H%M%SZ)"
backup_file="backups/hookd-db-${timestamp}.dump"
partial_file="${backup_file}.partial"
checksum_file="${backup_file}.sha256"
checksum_partial="${checksum_file}.partial"

cleanup() {
  rm -f "$partial_file" "$checksum_partial"
}
trap cleanup EXIT

# Write to private temporary files; incomplete artifacts are never published.
docker compose --env-file .env.production -f infrastructure/docker/docker-compose.production.yml exec -T db \
  sh -c 'pg_dump -U "$POSTGRES_USER" -d "$POSTGRES_DB" -Fc' > "$partial_file"

if [[ ! -s "$partial_file" ]]; then
  echo "Backup failed: dump file is empty." >&2
  exit 1
fi

# Validate the archive before preparing its final name.
docker compose --env-file .env.production -f infrastructure/docker/docker-compose.production.yml exec -T db \
  pg_restore --list < "$partial_file" > /dev/null

# Store only the basename in the checksum manifest so it remains valid if the
# dump and manifest are copied together to a different directory or host.
checksum="$(sha256sum "$partial_file" | awk '{print $1}')"
printf '%s  %s\n' "$checksum" "$(basename "$backup_file")" > "$checksum_partial"
chmod 600 "$partial_file" "$checksum_partial"
mv "$partial_file" "$backup_file"
mv "$checksum_partial" "$checksum_file"
chmod 600 "$backup_file" "$checksum_file"

# Retention runs only after both validated artifacts have been published.
find backups -maxdepth 1 -type f -name 'hookd-db-*.dump' -mtime +7 -delete
find backups -maxdepth 1 -type f -name 'hookd-db-*.dump.sha256' -mtime +7 -delete

echo "Database backup created and validated: $backup_file"
echo "SHA-256 checksum: $checksum_file"
echo "Copy both files off the VM; local backups alone do not protect against VM loss."
