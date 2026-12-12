#!/usr/bin/env bash
set -euo pipefail
source_root="$(cd "$(dirname "${BASH_SOURCE[0]}")/../.." && pwd)"
tmp="$(mktemp -d)"
trap 'rm -rf "$tmp"' EXIT
mkdir -p "$tmp/project/scripts/deploy" "$tmp/project/backups" "$tmp/bin"
cp "$source_root/scripts/deploy/backup-postgres.sh" "$tmp/project/scripts/deploy/backup-postgres.sh"
touch "$tmp/project/.env.production"
cat > "$tmp/bin/docker" <<'STUB'
#!/usr/bin/env bash
set -euo pipefail
case "$*" in
  *pg_dump*)
    if [[ "${FAIL_DUMP:-0}" == "1" ]]; then
      echo "simulated pg_dump failure" >&2
      exit 42
    fi
    printf 'HOOKD_TEST_CUSTOM_FORMAT_DUMP\\n'
    ;;
  *"pg_restore --list"*)
    input="$(cat)"
    [[ "$input" == *"HOOKD_TEST_CUSTOM_FORMAT_DUMP"* ]]
    ;;
  *)
    echo "unexpected docker invocation: $*" >&2
    exit 2
    ;;
esac
STUB
chmod +x "$tmp/bin/docker"
touch -d '10 days ago' "$tmp/project/backups/hookd-db-old.dump"
touch -d '10 days ago' "$tmp/project/backups/hookd-db-old.dump.sha256"
(
  cd "$tmp/project"
  PATH="$tmp/bin:$PATH" bash scripts/deploy/backup-postgres.sh
)
shopt -s nullglob
dumps=("$tmp/project"/backups/hookd-db-*.dump)
[[ "${#dumps[@]}" -eq 1 ]]
backup="${dumps[0]}"
[[ -s "$backup" ]]
[[ "$(stat -c '%a' "$tmp/project/backups")" == "700" ]]
[[ "$(stat -c '%a' "$backup")" == "600" ]]
[[ -f "$backup.sha256" ]]
(cd "$(dirname "$backup")" && sha256sum --check --status "$(basename "$backup").sha256")
[[ ! -e "$tmp/project/backups/hookd-db-old.dump" ]]
if (cd "$tmp/project" && FAIL_DUMP=1 PATH="$tmp/bin:$PATH" bash scripts/deploy/backup-postgres.sh); then
  echo "Expected simulated dump failure to fail." >&2
  exit 1
fi
[[ ! -e "$tmp/project"/backups/*.partial ]]
echo "Production backup script tests passed: validation, checksum, permissions, retention, and failure cleanup."
