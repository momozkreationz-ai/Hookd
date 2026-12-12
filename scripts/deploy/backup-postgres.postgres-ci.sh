#!/usr/bin/env bash
set -euo pipefail
ROOT_DIR="$(cd "$(dirname "\${BASH_SOURCE[0]}")/../.." && pwd)"
cd "$ROOT_DIR"
: "\${PG_CONTAINER:?PG_CONTAINER must identify the disposable CI PostgreSQL container}"
: "\${REAL_DOCKER:?REAL_DOCKER must point to the real Docker executable}"
restore_db="hookd_phase8_script_restore"
backup_file=""
mkdir -p backups

tmp="$(mktemp -d)"
cleanup() {
  rm -f .env.production
  if [[ -n "$backup_file" ]]; then
    rm -f "$backup_file" "$backup_file.sha256"
  fi
  "$REAL_DOCKER" exec "$PG_CONTAINER" dropdb -U hookd --if-exists "$restore_db" >/dev/null 2>&1 || true
  "$REAL_DOCKER" exec "$PG_CONTAINER" psql -U hookd -d hookd_test -c "DROP TABLE IF EXISTS public.phase8_script_backup_probe" >/dev/null 2>&1 || true
  rm -rf "$tmp"
}
trap cleanup EXIT

"$REAL_DOCKER" exec "$PG_CONTAINER" psql -U hookd -d hookd_test -v ON_ERROR_STOP=1 \
  -c "DROP TABLE IF EXISTS public.phase8_script_backup_probe; CREATE TABLE public.phase8_script_backup_probe (id integer PRIMARY KEY, marker text NOT NULL); INSERT INTO public.phase8_script_backup_probe VALUES (1, 'production-script-restore-ok'), (2, 'second-row')"
"$REAL_DOCKER" exec "$PG_CONTAINER" createdb -U hookd "$restore_db"

cat > "$tmp/docker" <<'DOCKER_STUB'
#!/usr/bin/env bash
set -euo pipefail
case "$*" in
  *pg_dump*)
    exec "$REAL_DOCKER" exec "$PG_CONTAINER" pg_dump -U hookd -d hookd_test -Fc
    ;;
  *"pg_restore --list"*)
    exec "$REAL_DOCKER" exec -i "$PG_CONTAINER" pg_restore --list
    ;;
  *"pg_restore --exit-on-error"*)
    exec "$REAL_DOCKER" exec -i "$PG_CONTAINER" pg_restore --exit-on-error -U "$POSTGRES_USER" -d "$POSTGRES_DB" --clean --if-exists --no-owner
    ;;
  *)
    echo "Unexpected Docker command in disposable PostgreSQL test: $*" >&2
    exit 2
    ;;
esac
DOCKER_STUB
chmod 700 "$tmp/docker"

printf 'POSTGRES_USER=hookd\nPOSTGRES_DB=hookd_test\n' > .env.production
PATH="$tmp:$PATH" bash scripts/deploy/backup-postgres.sh
backup_file="$(find backups -maxdepth 1 -type f -name 'hookd-db-*.dump' -print -quit)"
[[ -n "$backup_file" && -s "$backup_file" && -s "$backup_file.sha256" ]]

printf 'POSTGRES_USER=hookd\nPOSTGRES_DB=%s\n' "$restore_db" > .env.production
printf 'RESTORE\n' | PATH="$tmp:$PATH" bash scripts/deploy/restore-postgres.sh "$backup_file"

restored_count="$("$REAL_DOCKER" exec "$PG_CONTAINER" psql --no-psqlrc --tuples-only --no-align -U hookd -d "$restore_db" \
  -c "SELECT count(*) FROM public.phase8_script_backup_probe WHERE marker IN ('production-script-restore-ok', 'second-row')")"
[[ "$restored_count" == "2" ]]
echo "Production backup and restore scripts successfully restored verified rows into a separate disposable PostgreSQL database."
