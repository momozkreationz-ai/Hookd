#!/usr/bin/env bash
set -euo pipefail
ROOT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")/../.." && pwd)"
cd "$ROOT_DIR"
if [[ ! -f .env.production ]]; then
  echo "Missing .env.production. Copy .env.production.example and set real values."
  exit 1
fi
set -a
source .env.production
set +a
for name in HOOKD_DOMAIN POSTGRES_USER POSTGRES_DB POSTGRES_PASSWORD JWT_ACCESS_SECRET; do
  if [[ -z "${!name:-}" ]]; then echo "Required setting is missing: $name"; exit 1; fi
done
if [[ "$HOOKD_DOMAIN" == *example.com* || "$HOOKD_DOMAIN" == *" "* ]]; then
  echo "HOOKD_DOMAIN must be replaced with your real DNS hostname."; exit 1
fi
if [[ "${#JWT_ACCESS_SECRET}" -lt 32 || "$JWT_ACCESS_SECRET" == replace-* ]]; then
  echo "JWT_ACCESS_SECRET must be a unique secret with at least 32 characters."; exit 1
fi
if [[ "$POSTGRES_PASSWORD" == replace-* || ! "$POSTGRES_PASSWORD" =~ ^[A-Za-z0-9_-]{24,}$ ]]; then
  echo "POSTGRES_PASSWORD must be at least 24 URL-safe characters (letters, numbers, _ or -)."; exit 1
fi

# Object storage is optional for a deployment with uploads disabled, but partial
# credentials can produce confusing runtime failures. Require all credentials together.
storage_configured=0
for name in OBJECT_STORAGE_ENDPOINT OBJECT_STORAGE_BUCKET OBJECT_STORAGE_ACCESS_KEY_ID OBJECT_STORAGE_SECRET_ACCESS_KEY; do
  if [[ -n "${!name:-}" ]]; then storage_configured=$((storage_configured + 1)); fi
done
if [[ "$storage_configured" -ne 0 && "$storage_configured" -ne 4 ]]; then
  echo "Object storage is partially configured. Set endpoint, bucket and both credentials together, or leave all four empty."
  exit 1
fi
if [[ "$storage_configured" -eq 4 ]]; then
  if [[ ! "$OBJECT_STORAGE_ENDPOINT" =~ ^https://[^[:space:]]+$ ]]; then
    echo "OBJECT_STORAGE_ENDPOINT must be an HTTPS endpoint."
    exit 1
  fi
  if [[ "$OBJECT_STORAGE_BUCKET" =~ [[:space:]] ]]; then
    echo "OBJECT_STORAGE_BUCKET must not contain whitespace."
    exit 1
  fi
fi
docker compose --env-file .env.production -f infrastructure/docker/docker-compose.production.yml config --quiet
echo "Production configuration is valid. No secrets were printed."
