#!/bin/bash
# M4-T7: installs Lightwell into Claude Code for real (with the opt-in per-prompt hook), asks a design question, checks that the hook ran, that the model saw
# the sheet, that the owner would see the stamp, and that the MCP server connects; then uninstalls and proves that
# settings.json and the MCP list are as they were.
#
#   scripts/live-claude.sh [--keep] [--home <dir>]
#
# --keep   leave the install in place (no uninstall, no diff)
# --home   use another home folder instead of the real one (a rehearsal; `claude` runs with HOME set to it)
#
# Touches, on the real home: ~/.claude/settings.json, ~/.claude/skills/lightwell/, ~/.claude.json (through `claude mcp`).
# Copies of the first two and of the MCP list go to the sandbox first; the library, cache, state and logs are a sandbox too.
set -u

KEEP=0
LIVE_HOME="$HOME"
HOME_ARG=()
while [ $# -gt 0 ]; do
  case "$1" in
    --keep) KEEP=1 ;;
    --home) shift; LIVE_HOME="$1"; HOME_ARG=(--home "$LIVE_HOME") ;;
    *) echo "usage: scripts/live-claude.sh [--keep] [--home <dir>]" >&2; exit 2 ;;
  esac
  shift
done

ROOT=$(cd "$(dirname "$0")/.." && pwd)
. "$ROOT/scripts/sandbox.sh" || exit 1
TASTE="$ROOT/dist/taste"
[ -x "$TASTE" ] || "$ROOT/scripts/build.sh" || { echo "live: could not build dist/taste"; exit 1; }
command -v claude >/dev/null || { echo "live: claude is not on PATH"; exit 1; }
command -v jq >/dev/null || { echo "live: jq is not on PATH"; exit 1; }

CLAUDE_DIR="$LIVE_HOME/.claude"
SETTINGS="$CLAUDE_DIR/settings.json"
CLAUDE_JSON="$LIVE_HOME/.claude.json"
SKILL_DIR="$CLAUDE_DIR/skills/lightwell"
BK="$LW_SANDBOX/real-backup"
mkdir -p "$BK"

if [ -e "$SKILL_DIR" ] || { [ -f "$SETTINGS" ] && rg -q ' hook claude-' "$SETTINGS"; }; then
  echo "live: Lightwell is already installed in $CLAUDE_DIR; run taste uninstall claude first"
  exit 1
fi

# 1. backups, taken before anything is touched
[ -f "$SETTINGS" ] && cp -p "$SETTINGS" "$BK/settings.json"
[ -f "$CLAUDE_JSON" ] && cp -p "$CLAUDE_JSON" "$BK/claude.json"
jq -S '.mcpServers // {}' "$CLAUDE_JSON" > "$BK/mcp-before.json" 2>/dev/null || echo '{}' > "$BK/mcp-before.json"
[ -f "$SETTINGS" ] && jq -S . "$SETTINGS" > "$BK/settings-before.sorted.json"

INSTALLED=0
RESTORED=skipped
finish_restore() {
  [ "$INSTALLED" = 1 ] || return 0
  if [ "$KEEP" = 1 ]; then RESTORED=skipped; return 0; fi
  "$TASTE" uninstall claude ${HOME_ARG[@]+"${HOME_ARG[@]}"} >/dev/null 2>"$LW_SANDBOX/uninstall.err"
  local ok=true
  if [ -f "$BK/settings.json" ]; then
    jq -S . "$SETTINGS" 2>/dev/null | diff -q - "$BK/settings-before.sorted.json" >/dev/null || ok=false
  else
    [ ! -e "$SETTINGS" ] || ok=false
  fi
  jq -S '.mcpServers // {}' "$CLAUDE_JSON" 2>/dev/null | diff -q - "$BK/mcp-before.json" >/dev/null || ok=false
  [ ! -e "$SKILL_DIR" ] || ok=false
  RESTORED=$ok
  INSTALLED=0
}
trap finish_restore EXIT

# 2. a library for the model to draw from, and the install
(cd "$ROOT" && bun scripts/make-demo-library.ts --n 60 >/dev/null) || { echo "live: could not build the demo library"; exit 1; }
"$TASTE" install claude --every-prompt ${HOME_ARG[@]+"${HOME_ARG[@]}"} --json > "$LW_SANDBOX/install.json" || { echo "live: install failed"; exit 1; }
INSTALLED=1

# 3. ask
WORK="$LW_SANDBOX/poster-work"
mkdir -p "$WORK" && echo 'body { background: #f2d9b8; }' > "$WORK/poster.css"
STREAM="$LW_SANDBOX/stream.jsonl"
DEBUG="$LW_SANDBOX/claude-debug.log"
PROMPT='Design a warm poster for a beat tape. First quote, exactly, the first line of any Lightwell context you were given.'
(cd "$WORK" && HOME="$LIVE_HOME" perl -e 'alarm shift; exec @ARGV' 300 claude -p "$PROMPT" --output-format stream-json --verbose --no-session-persistence --debug-file "$DEBUG" > "$STREAM" 2> "$LW_SANDBOX/claude.err")

# 4. checks
HOOK_RAN=false
rg -q 'hook claude-prompt' "$DEBUG" 2>/dev/null && HOOK_RAN=true
REPLY=$(jq -r 'select(.type=="assistant") | .message.content[]? | select(.type=="text") | .text' "$STREAM" 2>/dev/null; jq -r 'select(.type=="result") | .result // empty' "$STREAM" 2>/dev/null)
STAMP_IN_REPLY=false
printf '%s' "$REPLY" | rg -q 'Lightwell: [0-9]+ references?, run .?taste why' && STAMP_IN_REPLY=true
SYSTEM_MESSAGE=false
jq -r 'select(.type=="system") | .content // empty' "$STREAM" 2>/dev/null | rg -q 'Lightwell: [0-9]+ references?, run .?taste why' && SYSTEM_MESSAGE=true
MCP_CONNECTED=false
(cd "$WORK" && HOME="$LIVE_HOME" perl -e 'alarm shift; exec @ARGV' 60 claude mcp get lightwell > "$LW_SANDBOX/mcp-get.txt" 2>&1)
rg -q 'Connected' "$LW_SANDBOX/mcp-get.txt" && MCP_CONNECTED=true

# 5. put everything back
finish_restore
trap - EXIT

RESULT=FAIL
if [ "$HOOK_RAN" = true ] && [ "$STAMP_IN_REPLY" = true ] && [ "$SYSTEM_MESSAGE" = true ] && [ "$MCP_CONNECTED" = true ]; then
  if [ "$RESTORED" = true ] || [ "$RESTORED" = skipped ]; then RESULT=PASS; fi
fi
echo "live: hook_ran=$HOOK_RAN stamp_in_reply=$STAMP_IN_REPLY system_message_seen=$SYSTEM_MESSAGE mcp_connected=$MCP_CONNECTED restored=$RESTORED $RESULT"
if [ "$RESULT" != PASS ]; then
  echo "live: evidence is in $LW_SANDBOX (stream.jsonl, claude-debug.log, mcp-get.txt, claude.err, uninstall.err)" >&2
  exit 1
fi
rm -rf "$LW_SANDBOX"
