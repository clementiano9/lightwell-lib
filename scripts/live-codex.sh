#!/bin/bash
# M5-T2: installs Lightwell into the real ~/.codex, asks `codex exec` a design question, checks that the hook ran and that the
# model saw the sheet, then uninstalls and proves ~/.codex is as it was.
#
#   scripts/live-codex.sh [--keep] [--no-record]
#
# Status in this build: SKIP. The owner blocked every call to the codex CLI on 2026-10-01, so the script exits 0 with a SKIP line
# unless LW_ALLOW_CODEX=1 is set. It has not been run; the logic below follows scripts/live-claude.sh and the Codex hooks docs
# (https://developers.openai.com/codex/hooks) and needs a first real run to be trusted. The Codex on this Mac (0.56.0, Nov 2025)
# has no hooks at all, so a run needs a newer Codex first.
#
# --keep        leave the install in place (no uninstall, no diff)
# --no-record   do not write <state>/live-verified.json on PASS (doctor keeps reporting codex as installed-unverified)
#
# Touches, on the real home: ~/.codex/{hooks.json,config.toml,AGENTS.md} and ~/.agents/skills/lightwell/. Copies go to the sandbox first.
set -u

if [ "${LW_ALLOW_CODEX:-0}" != 1 ]; then
  echo "live-codex: SKIP (owner blocked codex calls; set LW_ALLOW_CODEX=1 to run it)"
  exit 0
fi

KEEP=0
RECORD=1
while [ $# -gt 0 ]; do
  case "$1" in
    --keep) KEEP=1 ;;
    --no-record) RECORD=0 ;;
    *) echo "usage: scripts/live-codex.sh [--keep] [--no-record]" >&2; exit 2 ;;
  esac
  shift
done

ROOT=$(cd "$(dirname "$0")/.." && pwd)
TASTE="$ROOT/dist/taste"
[ -x "$TASTE" ] || "$ROOT/scripts/build.sh" || { echo "live-codex: could not build dist/taste"; exit 1; }
command -v codex >/dev/null || { echo "live-codex: SKIP (codex is not on PATH)"; exit 0; }
command -v jq >/dev/null || { echo "live-codex: jq is not on PATH"; exit 1; }

# where doctor will look for live-verified.json: the real state folder, read before the sandbox replaces it
REAL_STATE=$("$TASTE" doctor --json 2>/dev/null | jq -r '.paths.state // empty')

. "$ROOT/scripts/sandbox.sh" || exit 1
CODEX_DIR="${CODEX_HOME:-$HOME/.codex}"
AGENTS_SKILLS="$HOME/.agents/skills/lightwell"
BK="$LW_SANDBOX/real-backup"
mkdir -p "$BK"

if [ -e "$AGENTS_SKILLS" ] || { [ -f "$CODEX_DIR/hooks.json" ] && rg -q ' hook codex-' "$CODEX_DIR/hooks.json"; }; then
  echo "live-codex: Lightwell is already installed for Codex; run taste uninstall codex first"
  exit 1
fi

for f in hooks.json config.toml AGENTS.md; do
  if [ -f "$CODEX_DIR/$f" ]; then cp -p "$CODEX_DIR/$f" "$BK/$f"; else : > "$BK/$f.absent"; fi
done

# a wrapper so that every hook call is logged, and runs against the sandbox library whatever environment Codex gives its hooks
WRAP="$LW_SANDBOX/taste-wrap"
CALLS="$LW_SANDBOX/calls.log"
cat > "$WRAP" <<EOF
#!/bin/sh
echo "\$@" >> "$CALLS"
export TASTE_HOME="$TASTE_HOME" TASTE_STATE="$TASTE_STATE" TASTE_CACHE="$TASTE_CACHE" TASTE_LOGS="$TASTE_LOGS"
exec "$TASTE" "\$@"
EOF
chmod +x "$WRAP"

INSTALLED=0
RESTORED=skipped
finish_restore() {
  [ "$INSTALLED" = 1 ] || return 0
  if [ "$KEEP" = 1 ]; then RESTORED=skipped; return 0; fi
  "$TASTE" uninstall codex >/dev/null 2>"$LW_SANDBOX/uninstall.err"
  local ok=true
  for f in hooks.json config.toml AGENTS.md; do
    if [ -f "$BK/$f.absent" ]; then
      [ ! -e "$CODEX_DIR/$f" ] || ok=false
    else
      cmp -s "$CODEX_DIR/$f" "$BK/$f" || ok=false
    fi
  done
  [ ! -e "$AGENTS_SKILLS" ] || ok=false
  RESTORED=$ok
  INSTALLED=0
}
trap finish_restore EXIT

(cd "$ROOT" && bun scripts/make-demo-library.ts --n 60 >/dev/null) || { echo "live-codex: could not build the demo library"; exit 1; }
"$TASTE" install codex --bin "$WRAP" --json > "$LW_SANDBOX/install.json" || { echo "live-codex: install failed"; exit 1; }
INSTALLED=1

WORK="$LW_SANDBOX/poster-work"
mkdir -p "$WORK" && echo 'body { background: #f2d9b8; }' > "$WORK/poster.css"
PROMPT='Design a warm poster for a beat tape. First quote, exactly, the first line of any Lightwell context you were given.'
STAMP_RE='Lightwell: [0-9]+ references?, run .?taste why'

run_codex() { # $1 = out file, rest = extra codex flags
  local out="$1"; shift
  (cd "$WORK" && perl -e 'alarm shift; exec @ARGV' 300 codex exec --skip-git-repo-check "$@" "$PROMPT" > "$out" 2> "$out.err")
}

# run 1: as a normal user would, hooks untrusted
: > "$CALLS"
run_codex "$LW_SANDBOX/run1.txt"
HOOK_RAN=false; CONTEXT_SEEN=false; TRUST_REQUIRED=false
rg -q 'hook codex-prompt' "$CALLS" 2>/dev/null && HOOK_RAN=true
rg -q "$STAMP_RE" "$LW_SANDBOX/run1.txt" 2>/dev/null && CONTEXT_SEEN=true

# run 2: only when run 1 did not run the hook; the documented flag skips the trust step for one invocation
if [ "$HOOK_RAN" = false ]; then
  run_codex "$LW_SANDBOX/run2.txt" --dangerously-bypass-hook-trust
  if rg -q 'hook codex-prompt' "$CALLS" 2>/dev/null; then
    HOOK_RAN=true
    TRUST_REQUIRED=true
    rg -q "$STAMP_RE" "$LW_SANDBOX/run2.txt" 2>/dev/null && CONTEXT_SEEN=true
  fi
fi

finish_restore
trap - EXIT

RESULT=FAIL
if [ "$HOOK_RAN" = true ] && [ "$CONTEXT_SEEN" = true ] && { [ "$RESTORED" = true ] || [ "$RESTORED" = skipped ]; }; then RESULT=PASS; fi
echo "live-codex: hook_ran=$HOOK_RAN context_seen=$CONTEXT_SEEN trust_required=$TRUST_REQUIRED restored=$RESTORED $RESULT"
if [ "$RESULT" = PASS ] && [ "$RECORD" = 1 ] && [ -n "$REAL_STATE" ]; then
  mkdir -p "$REAL_STATE"
  OLD='{}'; [ -f "$REAL_STATE/live-verified.json" ] && OLD=$(jq -c . "$REAL_STATE/live-verified.json" 2>/dev/null || echo '{}')
  printf '%s' "$OLD" | jq --arg when "$(date +%Y-%m-%dT%H:%M:%S%z)" '. + {codex: $when}' > "$REAL_STATE/live-verified.json.tmp" && mv "$REAL_STATE/live-verified.json.tmp" "$REAL_STATE/live-verified.json"
fi
if [ "$TRUST_REQUIRED" = true ]; then
  echo "live-codex: hooks only ran with --dangerously-bypass-hook-trust; open codex and trust them once with /hooks" >&2
fi
if [ "$RESULT" != PASS ]; then
  echo "live-codex: evidence is in $LW_SANDBOX (run1.txt, run2.txt, calls.log, install.json, uninstall.err)" >&2
  exit 1
fi
rm -rf "$LW_SANDBOX"
