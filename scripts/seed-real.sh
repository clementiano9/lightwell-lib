#!/usr/bin/env bash
# Seeds the real library from ~/ai-projects/design-inspirations (F-37, M7-T6).
#
#   scripts/seed-real.sh                 the real run: library ~/Taste, LaunchAgent com.lightwell.daemon. The owner runs it once.
#   scripts/seed-real.sh --sandbox       the same steps in a fresh temp sandbox with the test launchd label; nothing under $HOME is written
#   options: --seed <dir> (another source folder), --keep (sandbox only: leave the sandbox behind)
#
# Order: preflight, hash the source, import with the owner's note map, develop every frame (taste enrich --drain), install the daemon
# and wait until it answers, then check: 33 frames, taste doctor exit 0, source hashes unchanged, and the M1-T13 retrieval checks
# run against this very library (scripts/seed-test.ts --mode notes --against). The last line is
#   seed-real: frames=33 doctor=0 source_unchanged=true SEED notes PASS
# and the exit code is 0 only when all of it holds. The real run refuses a library that already has frames (exit 4), so it
# can be re-run safely; to redo a seed, move ~/Taste aside yourself. An existing LaunchAgent plist is copied to
# <state>/backups/seed-real-<time>/ before it is replaced.
set -uo pipefail

ROOT=$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)
SANDBOX=0
KEEP=0
SEED="${HOME}/ai-projects/design-inspirations"
while [ $# -gt 0 ]; do
  case "$1" in
    --sandbox) SANDBOX=1 ;;
    --keep) KEEP=1 ;;
    --seed) SEED="${2:?--seed needs a folder}"; shift ;;
    -h|--help) sed -n '2,14p' "$0" | sed 's/^# \{0,1\}//'; exit 0 ;;
    *) echo "seed-real: unknown option $1" >&2; exit 2 ;;
  esac
  shift
done

TASTE="$ROOT/dist/taste"
[ -x "$TASTE" ] || { echo "seed-real: $TASTE is missing, run scripts/build.sh first" >&2; exit 2; }
[ -x "$ROOT/dist/lightwell-vision" ] || { echo "seed-real: dist/lightwell-vision is missing, run scripts/build-swift.sh first" >&2; exit 2; }
[ -d "$SEED" ] || { echo "seed-real: no such source folder: $SEED" >&2; exit 2; }
for tool in jq bun shasum; do command -v "$tool" >/dev/null || { echo "seed-real: $tool is required" >&2; exit 2; }; done

WORK=$(mktemp -d "${TMPDIR:-/tmp}/seed-real.XXXXXX")
DAEMON_ARGS=()
DAEMON_INSTALLED=0
cleanup() {
  local code=$?
  if [ "$SANDBOX" = 1 ] && [ "$DAEMON_INSTALLED" = 1 ]; then
    "$TASTE" daemon uninstall ${DAEMON_ARGS[@]+"${DAEMON_ARGS[@]}"} >/dev/null 2>&1
    if launchctl list 2>/dev/null | rg -q "$TASTE_DAEMON_LABEL"; then echo "seed-real: WARN launchd job $TASTE_DAEMON_LABEL is still loaded" >&2; fi
  fi
  rm -rf "$WORK"
  if [ "$SANDBOX" = 1 ] && [ "$KEEP" = 0 ] && [ -n "${LW_SANDBOX:-}" ]; then rm -rf "$LW_SANDBOX"; fi
  exit $code
}
trap cleanup EXIT

if [ "$SANDBOX" = 1 ]; then
  # shellcheck disable=SC1091
  . "$ROOT/scripts/sandbox.sh"
  DAEMON_ARGS=(--label "$TASTE_DAEMON_LABEL" --plist-dir "$LW_SANDBOX/LaunchAgents")
  echo "seed-real: sandbox $LW_SANDBOX (test label $TASTE_DAEMON_LABEL)"
else
  echo "seed-real: REAL run, library from TASTE_HOME or config.json or ~/Taste, LaunchAgent com.lightwell.daemon"
  if "$TASTE" daemon status >/dev/null 2>&1; then
    echo "seed-real: a daemon is already running; stop it first (taste daemon stop)" >&2
    exit 4
  fi
fi

existing=$("$TASTE" list --json --limit 1 2>/dev/null | jq -r '.items|length' 2>/dev/null || echo "?")
if [ "$existing" != "0" ]; then
  if [ "$existing" = "?" ]; then echo "seed-real: the library could not be read; refusing to seed it (run taste doctor)" >&2
  else echo "seed-real: the library already has frames; refusing to seed it (move it aside if you want to start over)" >&2; fi
  exit 4
fi

hash_tree() { (cd "$SEED" && find . -type f | LC_ALL=C sort | while IFS= read -r f; do shasum -a 256 "$f"; done); }
hash_tree > "$WORK/source.before"
echo "seed-real: source $SEED ($(wc -l < "$WORK/source.before" | tr -d ' ') files hashed)"

if ! "$TASTE" import "$SEED" --from folder --note-map "$ROOT/seeds/design-inspirations.notes.json" --json > "$WORK/import.json"; then
  echo "seed-real: FAIL import exited non-zero" >&2
  exit 1
fi
echo "seed-real: import $(jq -c '{imported,skipped,errors}' "$WORK/import.json")"

"$TASTE" enrich --drain --json > "$WORK/drain.json" || echo "seed-real: WARN enrich --drain reported problems" >&2
echo "seed-real: develop $(jq -c '{processed,fixed,developing,failed}' "$WORK/drain.json" 2>/dev/null)"

daemon_ok=false
if [ "$SANDBOX" = 0 ]; then
  plist="$HOME/Library/LaunchAgents/com.lightwell.daemon.plist"
  if [ -f "$plist" ]; then
    stamp=$(date +%Y%m%d-%H%M%S)
    backup="$HOME/Library/Application Support/Lightwell/backups/seed-real-$stamp"
    mkdir -p "$backup" && cp "$plist" "$backup/" && echo "seed-real: existing plist saved to $backup"
  fi
fi
if "$TASTE" daemon install ${DAEMON_ARGS[@]+"${DAEMON_ARGS[@]}"} >/dev/null; then
  DAEMON_INSTALLED=1
  for _ in $(seq 1 40); do
    if "$TASTE" daemon status --json 2>/dev/null | jq -e '.running == true' >/dev/null 2>&1; then daemon_ok=true; break; fi
    sleep 0.5
  done
fi
echo "seed-real: daemon running=$daemon_ok"

"$TASTE" doctor --json > "$WORK/doctor.json" 2>/dev/null
doctor=$?
LIB=$(jq -r '.paths.library' "$WORK/doctor.json" 2>/dev/null)
frames=$("$TASTE" list --json --limit 100 | jq -r '.items|length')

hash_tree > "$WORK/source.after"
if cmp -s "$WORK/source.before" "$WORK/source.after"; then unchanged=true; else unchanged=false; fi

seed_line="SEED notes FAIL"
if [ -n "$LIB" ] && [ "$LIB" != null ]; then
  bun "$ROOT/scripts/seed-test.ts" --mode notes --against "$LIB" --import-report "$WORK/import.json" > "$WORK/seed-test.out" 2>&1
  seed_line=$(tail -1 "$WORK/seed-test.out")
  sed -n '1,200p' "$WORK/seed-test.out" | rg '^(Q[0-9]|  \*|  ok|  miss|FAIL|WARN|OCR|PATCH|import:|video|checked)' || true
fi

echo "seed-real: frames=$frames doctor=$doctor source_unchanged=$unchanged $seed_line"
if [ "$frames" = 33 ] && [ "$doctor" = 0 ] && [ "$unchanged" = true ] && [ "$seed_line" = "SEED notes PASS" ] && [ "$daemon_ok" = true ]; then
  exit 0
fi
[ "$daemon_ok" = true ] || echo "seed-real: FAIL the daemon did not come up (taste daemon status, then ~/Library/Logs/Lightwell/daemon.log)" >&2
exit 1
