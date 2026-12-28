#!/bin/bash
# Gate B (PLAN section 11, after M3 and M4): one `CHECK <id> PASS|FAIL|SKIP <detail>` line per check, then `GATE B PASS`
# only with zero FAIL. A check whose milestone task is not built yet is a SKIP that says which file is missing.
#
#   scripts/gate-b.sh [--only B5,B7] [--no-build] [--no-live]
#
# --no-live leaves out B9 (scripts/live-claude.sh), which installs into the real ~/.claude, runs `claude -p` and restores.
# B1 runs the Playwright files under node, one file at a time (each starts its own Chrome and daemon, and nine at once starve
# the timing checks), and takes minutes. V-iii compares ~/.claude/settings.json before and after the gate.
# V-ii (screenshots of Table and Loupe judged against the Step 4 sketches) needs a person or a model, so it is a SKIP here.
# No codex call is made anywhere.
. "$(dirname "${BASH_SOURCE[0]}")/gate-lib.sh"
gate_args "$@"
SETTINGS="$HOME/.claude/settings.json"
SETTINGS_BEFORE=$(mktemp "${TMPDIR:-/tmp}/lightwell-settings.XXXXXX")
if [ -f "$SETTINGS" ]; then cp "$SETTINGS" "$SETTINGS_BEFORE"; else : > "$SETTINGS_BEFORE"; fi
IMG="$ROOT/tests/fixtures/images"
DESIGN='{"hook_event_name":"UserPromptSubmit","prompt":"design a warm landing page hero for the beat tape","session_id":"t1","cwd":"/tmp"}'
SQL='{"hook_event_name":"UserPromptSubmit","prompt":"fix the failing sql migration in the users table","session_id":"t1","cwd":"/tmp"}'

b1() {
  command -v node >/dev/null || { echo "SKIP node is not installed"; return; }
  local files=() f out
  for f in tests/ui/*.test.mjs; do [ "$(basename "$f")" = extension.test.mjs ] || files+=("$f"); done
  [ ${#files[@]} -gt 0 ] || { echo "SKIP no tests/ui/*.test.mjs yet (M3)"; return; }
  out=$(node --test --test-concurrency=1 "${files[@]}" 2>&1)
  printf '%s\n' "$out" | rg '^# (tests|pass|fail)' || true
  local fail; fail=$(printf '%s\n' "$out" | rg -o '^# fail ([0-9]+)' -r '$1' | tail -n 1)
  [ "${fail:-x}" = 0 ] && echo "PASS node --test: ${#files[@]} files, # fail 0 (axe in a11y.test.mjs)" || echo "FAIL node --test # fail ${fail:-unknown}"
}

b1_export() {
  use_sandbox; bad=""
  bun scripts/make-demo-library.ts --n 30 >/dev/null
  local strip; strip=$("$TASTE" list --json | jq -r '[.items[]|(.strips // [])[]][0]')
  "$TASTE" export --strip "$strip" --html --out "$TASTE_STATE/page" >/dev/null 2>&1; expect "export exit" 0 "$?"
  expect "remote script or link in the page" 0 "$(rg -c '<(script|link)[^>]+(src|href)="https?://' "$TASTE_STATE/page/index.html" 2>/dev/null | wc -l | tr -d ' ')"
  verdict "static group page for '$strip' loads nothing from the network"
}

b2() {
  bad=""
  expect "banned fonts in app/" 1 "$(rg -il 'space grotesk|instrument serif|geist|syne|fraunces|\binter\b|dm sans|satoshi' app/ >/dev/null 2>&1; echo $?)"
  local line; line=$(bun scripts/tokens-check.ts 2>&1 | tail -n 1)
  case "$line" in "tokens PASS source="*) ;; *) bad="$bad${bad:+; }$line" ;; esac
  verdict "$line; no banned typeface under app/ (counts and badges are asserted in tests/ui/table.test.mjs, see B1)"
}

b3() {
  local out; out=$(bun test tests/e2e/api.test.ts tests/e2e/edit.test.ts 2>&1)
  printf '%s\n' "$out" | tail -n 4
  [ "$(count_of "$out" fail)" = 0 ] && echo "PASS PATCH, feedback and restore write the files: $(count_of "$out" pass) pass 0 fail (UI side: tests/ui, see B1)" || echo "FAIL api and edit tests: $(count_of "$out" fail) fail"
}

b4() {
  bad=""
  local out; out=$(bun test tests/unit/gate.test.ts 2>&1)
  expect "gate test failures" 0 "$(count_of "$out" fail)"
  local gate; gate=$(printf '%s\n' "$out" | rg -o 'gate recall=[0-9.]+ fpr=[0-9.]+' | tail -n 1)
  local real; real=$(bun scripts/gate-real-prompts.ts 2>&1 | tail -n 1)
  case "$real" in *" PASS "* | *" WARN "* | *" WARN") ;; *) bad="$bad${bad:+; }real prompts: $real" ;; esac
  # The second stage (sentence vectors, daemon only) on the labelled fixtures, including the prompts the keyword stage misses.
  local second; second=$(bun test tests/unit/semantic-gate.test.ts 2>&1)
  expect "semantic gate test failures" 0 "$(count_of "$second" fail)"
  local pooled; pooled=$(printf '%s\n' "$second" | rg -o 'gate2 pooled: .*' | tail -n 1)
  verdict "$gate; $real; ${pooled:-gate2 not measured}"
}

b5() {
  use_sandbox; bad=""
  bun scripts/make-demo-library.ts --n 60 >/dev/null
  local out
  out=$(printf '%s' "$DESIGN" | "$TASTE" hook claude-prompt | jq -r '.systemMessage, (.hookSpecificOutput.additionalContext|split("\n")[0]), (.hookSpecificOutput.additionalContext|length < 8000)' | paste -sd/ -)
  expect "design prompt" 'Lightwell: 5 references, run `taste why`/Lightwell: 5 references, run `taste why`/true' "$out"
  expect "non-design prompt output bytes" 0 "$(printf '%s' "$SQL" | "$TASTE" hook claude-prompt | wc -c | tr -d ' ')"
  echo 'not json' | "$TASTE" hook claude-prompt >/dev/null; expect "bad json exit" 0 "$?"
  TASTE_STATE=/nonexistent "$TASTE" hook claude-prompt < tests/fixtures/hook-design.json >/dev/null; expect "missing state exit" 0 "$?"
  local group; group=$(basename "$(find "$TASTE_HOME/strips" -name '*.md' | sort | head -n 1)" .md)
  mkdir -p "$TASTE_STATE/$group"
  expect "session card" true "$(printf '{"hook_event_name":"SessionStart","source":"startup","session_id":"t2","cwd":"%s"}' "$TASTE_STATE/$group" | "$TASTE" hook claude-session | jq -r '.hookSpecificOutput.additionalContext|startswith("Lightwell:")')"
  local line; line=$(bun scripts/bench-hook.ts --n 50 | tail -n 1)
  case "$line" in *" PASS "*) ;; *) bad="$bad${bad:+; }$line" ;; esac
  verdict "stamp, silence on non-design, fail-open, session card; $line"
}

b6() {
  use_sandbox; bad=""
  bun scripts/make-demo-library.ts --n 60 >/dev/null
  printf '%s' "$DESIGN" | "$TASTE" hook claude-prompt >/dev/null
  expect "first line" 'Lightwell: 5 references, run `taste why`' "$("$TASTE" why | head -n 1)"
  expect "harness and frames" "claude-code/5" "$("$TASTE" why --json | jq -r '.harness, (.frames|length)' | paste -sd/ -)"
  local sheet body why
  sheet=$(ls "$TASTE_HOME"/sheets/*/*.md | tail -n 1)
  body=$(awk 'f { print } /^---$/ { c++; if (c == 2) f = 1 }' "$sheet")
  why=$("$TASTE" why)
  expect "why starts with the saved sheet body" true "$([[ "$why" == "$body"* ]] && echo true || echo false)"
  verdict "taste why prints the saved sheet verbatim (stamp, 5 frames, patch) plus its provenance line"
}

b7() {
  use_sandbox; bad=""
  bun scripts/make-demo-library.ts --n 60 >/dev/null
  local up down
  up=$(bun tests/e2e/mcp-client.ts 2>&1); printf '%s\n' "$up"
  down=$(bun tests/e2e/mcp-client.ts --no-daemon 2>&1); printf '%s\n' "$down"
  expect "MCP with the daemon" "MCP PASS" "$(printf '%s\n' "$up" | tail -n 1)"
  expect "MCP without the daemon" "MCP PASS" "$(printf '%s\n' "$down" | tail -n 1)"
  verdict "MCP client PASS with the daemon up and down ($(printf '%s\n' "$up" | rg -o 'init_ms=[0-9]+' | head -n 1))"
}

b8() {
  use_sandbox; bad=""
  "$TASTE" install claude --home "$FAKE_HOME" --mcp-mode direct >/dev/null
  local lint; lint=$(bun scripts/skill-lint.ts "$FAKE_HOME/.claude/skills/lightwell/SKILL.md" | tail -n 1)
  case "$lint" in *" PASS") ;; *) bad="$bad${bad:+; }skill lint: $lint" ;; esac
  rm -rf "${FAKE_HOME:?}/.claude" "${FAKE_HOME:?}/.claude.json"
  cp -R tests/fixtures/home/. "$FAKE_HOME/" 2>/dev/null
  jq -S . "$FAKE_HOME/.claude/settings.json" > "$TASTE_STATE/before.json"
  "$TASTE" install claude --home "$FAKE_HOME" --mcp-mode direct --every-prompt >/dev/null && "$TASTE" install claude --home "$FAKE_HOME" --mcp-mode direct --every-prompt >/dev/null
  expect "one hook after two installs" 1 "$(jq '[.hooks.UserPromptSubmit[].hooks[]|select(.command|test(" hook claude-prompt$"))]|length' "$FAKE_HOME/.claude/settings.json")"
  expect "mcp entry" mcp "$(jq -r '.mcpServers.lightwell.args[0]' "$FAKE_HOME/.claude.json")"
  "$TASTE" uninstall claude --home "$FAKE_HOME" >/dev/null
  expect "settings after uninstall" reverted "$(jq -S . "$FAKE_HOME/.claude/settings.json" | diff -q - "$TASTE_STATE/before.json" >/dev/null && echo reverted || echo differs)"
  expect "dry run shows a diff" true "$([ "$("$TASTE" install claude --home "$FAKE_HOME" --dry-run | rg -c '^\+\+\+ ')" -ge 1 ] && echo true || echo false)"
  local out; out=$(bun test tests/e2e/install-claude.test.ts 2>&1)
  expect "install-claude test failures" 0 "$(count_of "$out" fail)"
  verdict "$lint; installer idempotent and reversible on a copy of the fixture home"
}

b9() {
  if [ "$NO_LIVE" = 1 ]; then echo "SKIP not run (--no-live): it installs into the real ~/.claude and calls claude -p"; return; fi
  command -v claude >/dev/null || { echo "SKIP claude is not on PATH"; return; }
  local line; line=$("$ROOT/scripts/live-claude.sh" 2>&1 | tail -n 1)
  case "$line" in *" PASS") echo "PASS $line" ;; *) echo "FAIL $line" ;; esac
}

b10() {
  local line; line=$(bun scripts/dr-audit.ts --through M4 2>&1 | tail -n 1)
  case "$line" in *" missing=0 "*" PASS") echo "PASS $line" ;; *) echo "FAIL $line" ;; esac
}

b6_feedback() {
  [ -f tests/e2e/feedback.test.ts ] || { echo "SKIP tests/e2e/feedback.test.ts does not exist yet (M4-T8 is not built)"; return; }
  local out; out=$(bun test tests/e2e/feedback.test.ts 2>&1)
  [ "$(count_of "$out" fail)" = 0 ] && echo "PASS feedback test: $(count_of "$out" pass) pass 0 fail" || echo "FAIL feedback test: $(count_of "$out" fail) fail"
}

v_sheets() {
  use_sandbox; bad=""
  bun scripts/make-demo-library.ts --n 60 >/dev/null
  local p
  for p in "warm poster for a beat tape" "quiet landing page hero" "dusk menu screen"; do "$TASTE" digest --for "$p" --save >/dev/null; done
  local report
  report=$(bun -e '
    const { readdirSync, readFileSync, existsSync } = require("node:fs");
    const { join } = require("node:path");
    const lib = process.env.TASTE_HOME;
    const sheets = readdirSync(join(lib, "sheets")).flatMap((m) => readdirSync(join(lib, "sheets", m)).map((f) => join(lib, "sheets", m, f)));
    let lines = 0, missing = 0, hexes = 0, hexMissing = 0;
    for (const s of sheets.slice(0, 3)) {
      for (const l of readFileSync(s, "utf8").split("\n")) {
        const m = /^\d+\. (.*)$/.exec(l);
        if (!m) continue;
        const f = m[1].split(" | ");
        const frame = f[f.length - 2], image = f[f.length - 1];
        lines++;
        if (!existsSync(frame)) { missing++; continue; }
        if (image !== "no image" && !existsSync(image)) missing++;
        const text = readFileSync(frame, "utf8").toLowerCase();
        for (const h of (f[3] ?? "").match(/#[0-9a-f]{6}/gi) ?? []) { hexes++; if (!text.includes(h.toLowerCase())) hexMissing++; }
      }
    }
    console.log(`sheets=${Math.min(3, sheets.length)} lines=${lines} missing_paths=${missing} hexes=${hexes} hex_not_in_frame=${hexMissing}`);
  ')
  echo "$report"
  case "$report" in "sheets=3 lines="*" missing_paths=0 "*" hex_not_in_frame=0") ;; *) bad="$report" ;; esac
  verdict "$report"
}

v_screens() { echo "SKIP needs a person or a model to judge Playwright screenshots against DR-23 and the Step 4 sketches"; }

v_settings() {
  if cmp -s "$SETTINGS" "$SETTINGS_BEFORE" || { [ ! -f "$SETTINGS" ] && [ ! -s "$SETTINGS_BEFORE" ]; }; then echo "PASS ~/.claude/settings.json is byte-identical to its copy from the start of the gate"; return; fi
  echo "FAIL ~/.claude/settings.json differs from its copy taken at the start of the gate (something edited it while the gate ran)"
}

build_all B
run_check B1 b1
run_check B1-export b1_export
run_check B2 b2
run_check B3 b3
run_check B4 b4
run_check B5 b5
run_check B6 b6
run_check B6-feedback b6_feedback
run_check B7 b7
run_check B8 b8
run_check B9 b9
run_check B10 b10
run_check V-i v_sheets
run_check V-ii v_screens
run_check V-iii v_settings
rm -f "$SETTINGS_BEFORE"
finish B
