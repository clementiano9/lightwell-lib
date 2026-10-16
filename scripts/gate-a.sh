#!/bin/bash
# Gate A (PLAN section 11, after M0 to M2): one `CHECK <id> PASS|FAIL|SKIP <detail>` line per check, then `GATE A PASS`
# only with zero FAIL. Needs bun, jq, rg, curl, magick, exiftool; builds dist/taste (and the vision helper when missing).
#
#   scripts/gate-a.sh [--only A1,A7] [--no-build]
#
# Runs with LW_SLOW=1 so the 35 s retry-queue check is not skipped. Takes about 15 minutes. Every check works in a fresh sandbox
# (scripts/sandbox.sh); nothing touches ~/Taste, ~/.claude or the real LaunchAgents folder (the launchd check uses the test label).
# The search latency check wants an idle Mac: bench-search waits up to 3 minutes for the load average to drop and prints the load.
# V-i (thumbnails against palette and mood) needs a person or a model looking at images, so it is a SKIP here.
. "$(dirname "${BASH_SOURCE[0]}")/gate-lib.sh"
gate_args "$@"
SEED_DIR="$HOME/ai-projects/design-inspirations"
IMG="$ROOT/tests/fixtures/images"
INDEX_LINE='^- \d{4}-\d{2}-\d{2} \| [^|]+ \| (image|screenshot|page|video|audio|voice|text|file|prompt) \| [^|]* \| [^|]* \| [^|]* \| frames/[^|]+\.md$'

a1() {
  local out code pass skip fail audit
  out=$(bun test 2>&1); code=$?
  pass=$(count_of "$out" pass); skip=$(count_of "$out" skip); fail=$(count_of "$out" fail)
  printf '%s\n' "$out" | rg '^\(fail\)' || true
  audit=$(bun scripts/dr-audit.ts --through M2 2>&1 | tail -n 1)
  bad=""
  expect "bun test exit" 0 "$code"
  expect "bun test failures" 0 "$fail"
  case "$audit" in *" PASS") ;; *) bad="$bad${bad:+; }$audit" ;; esac
  verdict "$pass pass $skip skip $fail fail; $audit"
}

a1_types() {
  command -v tsc >/dev/null || { echo "SKIP tsc is not installed"; return; }
  local n; n=$(tsc --noEmit -p . 2>&1 | rg -c 'error TS' || true)
  [ "${n:-0}" = 0 ] && echo "PASS tsc --noEmit strict: 0 errors" || echo "FAIL tsc --noEmit: $n errors"
}

a2() {
  use_sandbox; bad=""
  expect "add file" "latent/true" "$("$TASTE" add "$IMG/dusk-grain.png" --json | jq -r '.state, (.path|test("/frames/[0-9]{4}-[0-9]{2}-[0-9]{2}-dusk-grain\\.md$"))' | paste -sd/ -)"
  expect "leading dash" image "$(cd "$IMG" && "$TASTE" add --json -- -dash.png | jq -r .type)"
  expect "stdin text" text "$(echo "warm dusk menu idea" | "$TASTE" add - --json | jq -r .type)"
  expect "duplicate" true "$("$TASTE" add "$IMG/dusk-grain.png" --json | jq -r .duplicate)"
  local line; line=$(bun scripts/bench-add.ts --n 30 | tail -n 1)
  case "$line" in *" PASS "*) ;; *) bad="$bad${bad:+; }add latency: $line" ;; esac

  for f in "$IMG"/*.png; do "$TASTE" add "$f" >/dev/null; done
  "$TASTE" search dusk --json | jq -c '[.results[].uid]' > "$TASTE_STATE/a.json"
  rm -rf "${TASTE_CACHE:?}"/*
  local frames files
  frames=$("$TASTE" reindex --json | jq -r .frames); files=$(ls "$TASTE_HOME"/frames/*.md | wc -l | tr -d ' ')
  expect "reindex frames" "$files" "$frames"
  expect "search order after reindex" same "$("$TASTE" search dusk --json | jq -c '[.results[].uid]' | diff -q - "$TASTE_STATE/a.json" >/dev/null && echo same || echo different)"
  local a b; a=$(shasum "$TASTE_HOME/INDEX.md"); "$TASTE" reindex >/dev/null; b=$(shasum "$TASTE_HOME/INDEX.md")
  expect "INDEX.md stable" "$a" "$b"
  expect "INDEX.md frame lines" "$files" "$(rg -c "$INDEX_LINE" "$TASTE_HOME/INDEX.md")"
  expect "PATCH.md next to INDEX.md" true "$([ -f "$TASTE_HOME/PATCH.md" ] && echo true || echo false)"
  verdict "$line; $frames frames; INDEX.md stable and regex-valid"
}

a2_roundtrip() {
  local line; line=$(bun scripts/roundtrip.ts | tail -n 1)
  case "$line" in "roundtrip PASS"*) echo "PASS $line" ;; *) echo "FAIL $line" ;; esac
}

a3() {
  use_sandbox; bad=""
  "$TASTE" add "$IMG/night.png" >/dev/null
  "$TASTE" doctor >/dev/null; expect "clean library exit" 0 "$?"
  local f; f=$(ls "$TASTE_HOME"/frames/*.md | head -n 1)
  printf -- '---\nlightwell: x\n---\n' > "$f"
  expect "corrupt frame named once" 1 "$("$TASTE" doctor 2>/dev/null | rg -c "$(basename "$f")")"
  "$TASTE" doctor >/dev/null 2>&1; expect "corrupt library exit" 6 "$?"
  verdict "clean exit 0; corrupted frame named once; exit 6"
}

a4() {
  use_sandbox; bad=""
  local u; u=$("$TASTE" add "$IMG/text-menu.png" --json | jq -r .uid)
  expect "degraded stages" "skip:missing-lightwell-vision/skip:missing-magick/ok/true" \
    "$(TASTE_VISION=/nonexistent PATH=/usr/bin:/bin "$TASTE" enrich --uid "$u" --json | jq -r '.stages.ocr, .stages.palette, .stages.thumb, .done' | paste -sd/ -)"
  expect "state while degraded" developing "$("$TASTE" get "$u" --json | jq -r .state)"
  "$TASTE" reindex --enrich-missing >/dev/null
  expect "ocr after recovery" ok "$("$TASTE" get "$u" --json | jq -r .enrich.stages.ocr)"
  expect "state after recovery" fixed "$("$TASTE" get "$u" --json | jq -r .state)"
  verdict "stripped PATH skips ocr and palette, thumb still ok; reindex --enrich-missing fixes the frame"
}

a5() {
  bad=""
  local out; out=$(bun test tests/unit/light.test.ts tests/unit/tags.test.ts tests/unit/rank.test.ts 2>&1)
  expect "light, tags and rank tests failures" 0 "$(count_of "$out" fail)"
  local m; m=$(scripts/m1-acceptance.sh T5 T7 T8 2>&1)
  printf '%s\n' "$m"
  case "$m" in *"failures: 0"*) ;; *) bad="$bad${bad:+; }m1-acceptance T5 T7 T8: $(printf '%s\n' "$m" | rg '^FAIL' | head -n 3 | tr '\n' ' ')" ;; esac
  if [ -d "$SEED_DIR" ]; then
    local v; v=$(bun scripts/bench-vision.ts "$SEED_DIR" | tail -n 1)
    case "$v" in *" PASS "*) ;; *) bad="$bad${bad:+; }vision: $v" ;; esac
  else
    v="vision bench skipped (no seed folder)"
  fi
  verdict "light/tags/rank tests green; thumbnails, OCR, wordmark and --like; $v"
}

a5_search() {
  local out line load; out=$(bun scripts/bench-search.ts --frames 5000 2>&1); line=$(printf '%s\n' "$out" | tail -n 1)
  load=$(printf '%s\n' "$out" | rg -o 'load_average=[0-9.]+' | head -n 1)
  printf '%s\n' "$out"
  case "$line" in *" PASS "*) echo "PASS $line ($load)" ;; *) echo "FAIL $line ($load; rerun on an idle Mac before treating as final)" ;; esac
}

a6() {
  use_sandbox; bad=""
  export TASTE_NET=deny
  for f in "$IMG"/*.png "$ROOT"/tests/fixtures/audio/voice.m4a "$ROOT"/tests/fixtures/video/cuts.mp4; do "$TASTE" add "$f" --wait >/dev/null; done
  expect "net calls" 0 "$("$TASTE" stats --json | jq .net_calls_total)"
  expect "frames not done" 0 "$("$TASTE" list --json --limit 100 | jq '[.items[]|select(.enrich.done != true)]|length')"
  expect "fetch( outside net/fetch.ts" 0 "$(rg -n 'fetch\(' src | rg -v '^src/net/fetch.ts' | wc -l | tr -d ' ')"
  verdict "TASTE_NET=deny: 0 network calls, every fixture enriched, fetch( only in src/net/fetch.ts"
}

a7() {
  [ -d "$SEED_DIR" ] || { echo "SKIP seed folder $SEED_DIR is missing"; return; }
  bad=""
  local mode last
  for mode in notes bare; do
    last=$(bun scripts/seed-test.ts --mode "$mode" | tee /dev/stderr | tail -n 1)
    expect "seed $mode" "SEED $mode PASS" "$last"
  done
  verdict "SEED notes PASS, SEED bare PASS"
}

a8() {
  use_sandbox; bad=""
  start_daemon || { echo "FAIL the daemon did not come up"; return; }
  local t b; t=$(<"$TASTE_STATE/token"); b="http://127.0.0.1:$TASTE_PORT"
  code() { curl -s -o /dev/null -w '%{http_code}' "$@"; }
  expect "no token" 401 "$(code "$b/api/clips")"
  expect "foreign Host" 421 "$(code -H "Host: evil.example:$TASTE_PORT" -H "Authorization: Bearer $t" "$b/api/clips")"
  expect "token" 200 "$(code -H "Authorization: Bearer $t" "$b/api/clips")"
  expect "POST without X-Lightwell" 403 "$(code -X POST -H "Authorization: Bearer $t" -H 'Content-Type: application/json' -d '{"kind":"text","text":"x"}' "$b/api/clips")"
  expect "token file mode" 600 "$(stat -f '%Lp' "$TASTE_STATE/token")"
  expect "loopback listeners" 1 "$(lsof -nP -iTCP:"$TASTE_PORT" -sTCP:LISTEN | rg -c '127\.0\.0\.1:')"
  verdict "401 / 421 / 200 / 403, token mode 600, one listener on 127.0.0.1"
}

a8_launchd() {
  use_sandbox; bad=""
  local label=$TASTE_DAEMON_LABEL
  lw_register launchd "$label"
  trap '"$TASTE" daemon uninstall --label "$label" >/dev/null 2>&1; rm -rf "${LW_SANDBOX:?}"' EXIT
  "$TASTE" daemon install --label "$label" --plist-dir "$TASTE_STATE/LaunchAgents" >/dev/null 2>&1
  sleep 2
  expect "health" true "$(curl -s "http://127.0.0.1:$TASTE_PORT/health" | jq -r .ok)"
  expect "launchd state" 1 "$(launchctl print "gui/$(id -u)/$label" 2>/dev/null | rg -c 'state = running')"
  "$TASTE" daemon uninstall --label "$label" >/dev/null 2>&1
  expect "after uninstall" gone "$(launchctl print "gui/$(id -u)/$label" >/dev/null 2>&1 && echo present || echo gone)"
  verdict "test label up (/health ok, state = running) and gone after uninstall"
}

a9() {
  bad=""
  local line out
  line=$(bun scripts/bench-ingest.ts --n 200 | tail -n 1)
  case "$line" in *"dup_ok=true PASS"*) ;; *) bad="$bad${bad:+; }ingest: $line" ;; esac
  out=$(bun test tests/e2e/watch.test.ts tests/e2e/retry.test.ts 2>&1)
  expect "watch and retry failures" 0 "$(count_of "$out" fail)"
  expect "watch and retry skips (LW_SLOW=1)" 0 "$(count_of "$out" skip)"
  verdict "$line; watcher race and retry queue green"
}

a10() {
  bad=""
  local out line; out=$(bun test tests/unit/sheet.test.ts 2>&1)
  expect "sheet test failures" 0 "$(count_of "$out" fail)"
  line=$(bun scripts/bench-digest.ts --frames 500 --n 50 | tail -n 1)
  case "$line" in *" PASS "*) ;; *) bad="$bad${bad:+; }digest: $line" ;; esac
  verdict "sheet golden and fuzz green; $line"
}

v1() { echo "SKIP needs a person or a model to look at 6 thumbnails; informational in the plan"; }

v2() {
  use_sandbox; bad=""
  for f in "$IMG"/*.png; do "$TASTE" add "$f" --wait >/dev/null; done
  expect "/Users/ in frames" 0 "$(rg -c '/Users/' "$TASTE_HOME/frames" 2>/dev/null | wc -l | tr -d ' ')"
  expect "sandbox root in frames" 0 "$(rg -c "$LW_SANDBOX" "$TASTE_HOME/frames" 2>/dev/null | wc -l | tr -d ' ')"
  expect "sqlite files in the library" 0 "$(find "$TASTE_HOME" -name '*.sqlite*' | wc -l | tr -d ' ')"
  verdict "no absolute path in frames, no sqlite file in the library"
}

v4() {
  local line; line=$(bun scripts/soak.ts --seconds 60 | tail -n 1)
  case "$line" in "SOAK "*" PASS") echo "PASS $line" ;; *) echo "FAIL $line" ;; esac
}

build_all A
run_check A1 a1
run_check A1-types a1_types
run_check A2 a2
run_check A2-roundtrip a2_roundtrip
run_check A3 a3
run_check A4 a4
run_check A5 a5
run_check A5-search a5_search
run_check A6 a6
run_check A7 a7
run_check A8 a8
run_check A8-launchd a8_launchd
run_check A9 a9
run_check A10 a10
run_check V-i v1
run_check V-ii v2
run_check V-iv v4
finish A
