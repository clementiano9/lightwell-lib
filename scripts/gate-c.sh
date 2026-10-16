#!/bin/bash
# Gate C (PLAN section 11): one `CHECK <id> PASS|FAIL|SKIP <detail>` line per check, then `GATE C PASS` only with zero FAIL.
#
#   scripts/gate-c.sh [--no-live]
#
# C1 to C4 and the verifier's check (i) are implemented here (M5). C5 to C12 are drop-ins: a check is run when
# scripts/gate-c.d/<id>.sh exists (it prints one line, `PASS|FAIL|SKIP <detail>`, and exits 0); otherwise it is a SKIP that says so.
# C5, C6, C7 and C12 run real work (the extension in Chrome for Testing, the app, Raycast and Finder, the DR audit), so the
# gate takes several minutes; C11 stays a SKIP because the real seed run is the owner's.
# C2-live is always a SKIP: the owner blocked the codex CLI, so no gate runs scripts/live-codex.sh. --no-live is accepted and ignored.
#
# Reads, never writes: ~/.claude/settings.json, ~/.claude.json and ~/.codex/hooks.json are copied into a sandbox home for check (i).
set -u

export LW_SLOW=1
unset LW_ALLOW_CODEX
ROOT=$(cd "$(dirname "$0")/.." && pwd)
cd "$ROOT" || exit 1
TASTE="$ROOT/dist/taste"
[ -x "$TASTE" ] || "$ROOT/scripts/build.sh" || { echo "CHECK build FAIL could not build dist/taste"; echo "GATE C FAIL"; exit 1; }

FAILS=0
check() { # id result detail
  echo "CHECK $1 $2 $3"
  [ "$2" = FAIL ] && FAILS=$((FAILS + 1))
  return 0
}

tests_line() { # files... : runs bun test, prints "<pass> pass <fail> fail" and returns bun's exit code
  local out; out=$(bun test "$@" 2>&1); local code=$?
  local pass fail
  pass=$(printf '%s\n' "$out" | rg -o '^ *([0-9]+) pass' -r '$1' | tail -1)
  fail=$(printf '%s\n' "$out" | rg -o '^ *([0-9]+) fail' -r '$1' | tail -1)
  echo "${pass:-0} pass ${fail:-0} fail"
  return $code
}

# C1 AGENTS.md block tests
d=$(tests_line tests/e2e/agents-md.test.ts tests/unit/managed-block.test.ts) && check C1 PASS "$d" || check C1 FAIL "$d"

# C2 Codex file tests; the live run is a SKIP unless the owner allows codex calls
d=$(tests_line tests/e2e/install-codex.test.ts tests/e2e/hook-harnesses.test.ts) && check C2 PASS "file tests: $d" || check C2 FAIL "file tests: $d"
# The owner has blocked every call to the codex CLI, so the live run is never made from a gate, with or without --no-live.
check C2-live SKIP "live-codex.sh not run: codex calls are blocked by the owner (a gate never calls codex)"

# C3 Gemini and Cursor: file shape, hook output, status installed-unverified
d=$(tests_line tests/e2e/install-gemini.test.ts tests/e2e/install-cursor.test.ts) && check C3 PASS "file tests: $d" || check C3 FAIL "file tests: $d"
got=$(
  . "$ROOT/scripts/sandbox.sh" || exit 1
  bun scripts/make-demo-library.ts --n 30 >/dev/null
  "$TASTE" install gemini --home "$FAKE_HOME" >/dev/null 2>&1
  jq -r '.mcpServers.lightwell.args[0], (.hooks.BeforeAgent[0].hooks[0].command|test("hook gemini-before-agent$"))' "$FAKE_HOME/.gemini/settings.json" | paste -sd/ -
  "$TASTE" install cursor --home "$FAKE_HOME" >/dev/null 2>&1
  jq -r '.version, (.hooks.sessionStart[0].command|test("hook cursor-session$"))' "$FAKE_HOME/.cursor/hooks.json" | paste -sd/ -
  mkdir -p "$TASTE_STATE/ui" && touch "$TASTE_STATE/ui/app.css"
  printf '{"cwd":"%s"}' "$TASTE_STATE/ui" | "$TASTE" hook cursor-session | jq -r '.additional_context|startswith("Lightwell:")'
  "$TASTE" doctor --json --home "$FAKE_HOME" | jq -r '[.integrations[]|select(.harness=="gemini" or .harness=="cursor")|.status]|unique|join(",")'
  rm -rf "$LW_SANDBOX"
)
want=$'mcp/true\n1/true\ntrue\ninstalled-unverified'
[ "$got" = "$want" ] && check C3-shape PASS "mcp/true, 1/true, session card true, installed-unverified" || check C3-shape FAIL "got: $(printf '%s' "$got" | tr '\n' ' ')"

# C4 install all, then uninstall all, leaves no residue
d=$(tests_line tests/e2e/install-all.test.ts) && check C4 PASS "file tests: $d" || check C4 FAIL "file tests: $d"
got=$(
  . "$ROOT/scripts/sandbox.sh" || exit 1
  cp -R tests/fixtures/home/. "$FAKE_HOME/" && mkdir -p "$TASTE_STATE/proj"
  "$TASTE" install all --home "$FAKE_HOME" --mcp-mode direct --project "$TASTE_STATE/proj" >/dev/null 2>&1
  "$TASTE" doctor --json --home "$FAKE_HOME" | jq -r '[.integrations[].status]|unique|join(",")'
  "$TASTE" uninstall all --home "$FAKE_HOME" >/dev/null 2>&1
  rg -il lightwell "$FAKE_HOME" "$TASTE_STATE/proj"; echo $?
  rm -rf "$LW_SANDBOX"
)
want=$'installed,installed-unverified\n1'
[ "$got" = "$want" ] && check C4-flow PASS "statuses installed,installed-unverified; no file mentions lightwell afterwards" || check C4-flow FAIL "got: $(printf '%s' "$got" | tr '\n' ' ')"

# C5 to C12: owned by M6 and M7
for id in C5 C6 C7 C8 C9 C10 C11 C12; do
  if [ -x "$ROOT/scripts/gate-c.d/$id.sh" ]; then
    line=$("$ROOT/scripts/gate-c.d/$id.sh" 2>&1 | tail -1)
    case "$line" in
      PASS*|FAIL*|SKIP*) check "$id" "${line%% *}" "${line#* }" ;;
      *) check "$id" FAIL "unexpected output: $line" ;;
    esac
  else
    check "$id" SKIP "no scripts/gate-c.d/$id.sh yet (M6 and M7 own this check)"
  fi
done

# Verifier's check (i): the owner's real Claude and Codex configs, copied, installed into and uninstalled from, must come back equal
got=$(
  . "$ROOT/scripts/sandbox.sh" || exit 1
  n=0
  for rel in .claude/settings.json .claude.json .codex/hooks.json; do
    if [ -f "$HOME/$rel" ]; then mkdir -p "$(dirname "$FAKE_HOME/$rel")"; cp "$HOME/$rel" "$FAKE_HOME/$rel"; cp "$HOME/$rel" "$LW_SANDBOX/before.$(echo "$rel" | tr / _)"; n=$((n + 1)); fi
  done
  "$TASTE" install all --home "$FAKE_HOME" --mcp-mode direct >/dev/null 2>&1
  "$TASTE" uninstall all --home "$FAKE_HOME" >/dev/null 2>&1
  bad=""
  for rel in .claude/settings.json .claude.json .codex/hooks.json; do
    [ -f "$LW_SANDBOX/before.$(echo "$rel" | tr / _)" ] || continue
    cmp -s "$FAKE_HOME/$rel" "$LW_SANDBOX/before.$(echo "$rel" | tr / _)" || { jq -S . "$FAKE_HOME/$rel" 2>/dev/null | diff -q - <(jq -S . "$LW_SANDBOX/before.$(echo "$rel" | tr / _)") >/dev/null 2>&1 || bad="$bad $rel"; }
  done
  extra=$(rg -il lightwell "$FAKE_HOME" 2>/dev/null | wc -l | tr -d ' ')
  echo "$n|${bad# }|$extra"
  rm -rf "$LW_SANDBOX"
)
IFS='|' read -r copied bad extra <<< "$got"
if [ "$copied" = 0 ]; then check C-real-config SKIP "none of the three real config files exists"
elif [ -z "$bad" ] && [ "$extra" = 0 ]; then check C-real-config PASS "$copied real files copied; each equal after install all and uninstall all; no leftover mention of lightwell"
else check C-real-config FAIL "differs:${bad:- none}; files mentioning lightwell: $extra"; fi

if [ "$FAILS" = 0 ]; then echo "GATE C PASS"; else echo "GATE C FAIL"; exit 1; fi
