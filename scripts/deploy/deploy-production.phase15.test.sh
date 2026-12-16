#!/usr/bin/env bash
set -euo pipefail
ROOT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")/../.." && pwd)"
TEMP_DIR="$(mktemp -d)"
trap 'rm -rf "$TEMP_DIR"' EXIT
mkdir -p "$TEMP_DIR/bin"
export HOOKD_DOCKER_CALL_LOG="$TEMP_DIR/docker-calls.log"
cat > "$TEMP_DIR/bin/docker" <<'DOCKER'
#!/usr/bin/env bash
set -euo pipefail
printf '%s\n' "$*" >> "$HOOKD_DOCKER_CALL_LOG"
if [[ "$*" == *"config --quiet"* ]]; then exit 0; fi
echo "Unexpected Docker command in deployment safety test: $*" >&2
exit 91
DOCKER
chmod +x "$TEMP_DIR/bin/docker"
export PATH="$TEMP_DIR/bin:$PATH"

bash "$ROOT_DIR/scripts/deploy/deploy-production.sh" --dry-run > "$TEMP_DIR/dry-run.log"
grep -q "Dry run only" "$TEMP_DIR/dry-run.log"
grep -q "config --quiet" "$HOOKD_DOCKER_CALL_LOG"
if grep -Eq '(^| )(build|up)( |$)' "$HOOKD_DOCKER_CALL_LOG"; then
  echo "Dry run unexpectedly attempted to build or start services." >&2
  exit 1
fi

: > "$HOOKD_DOCKER_CALL_LOG"
if bash "$ROOT_DIR/scripts/deploy/deploy-production.sh" --apply > "$TEMP_DIR/apply.log" 2>&1; then
  echo "Non-interactive apply unexpectedly succeeded." >&2
  exit 1
fi
grep -q "interactive terminal" "$TEMP_DIR/apply.log"
if grep -Eq '(^| )(build|up)( |$)' "$HOOKD_DOCKER_CALL_LOG"; then
  echo "Non-interactive apply attempted to change services." >&2
  exit 1
fi

echo "Deployment safety tests passed: dry-run is read-only and apply refuses non-interactive execution."
