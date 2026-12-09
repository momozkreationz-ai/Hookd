#!/usr/bin/env bash
set -euo pipefail
ROOT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")/../.." && pwd)"
cd "$ROOT_DIR"
if [[ ! -f .env.production ]]; then echo "Missing .env.production."; exit 1; fi
mkdir -p backups
chmod 700 backups
backup_file="backups/hookd-db-$(date -u +%Y%m%dT%H%M%SZ).dump"
umask 077
docker compose --env-file .env.production -f infrastructure/docker/docker-compose.production.yml exec -T db \
  sh -c 'pg_dump -U "$POSTGRES_USER" -d "$POSTGRES_DB" -Fc' > "$backup_file"
find backups -maxdepth 1 -type f -name 'hookd-db-*.dump' -mtime +7 -delete
echo "Database backup created: $backup_file"
echo "Copy this backup off the VM; local backups alone do not protect against VM loss."
