#!/bin/bash
# Runs the IMPLEMENTATION_PLAN acceptance commands of M7-T1 .. M7-T6, each from a fresh sandbox, and prints one line per check.
#   scripts/m7-acceptance.sh            all tasks (T6 is the sandbox rehearsal of seed-real.sh, about a minute)
#   scripts/m7-acceptance.sh T2 T5      only these tasks
# Exit 0 only when every selected check printed PASS. Needs dist/taste and dist/lightwell-vision (scripts/build.sh, scripts/build-swift.sh).
# Nothing here touches the real ~/Taste, the real LaunchAgents folder or the iCloud Drive inbox.
set -u
ROOT=$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)
cd "$ROOT" || exit 1
FAILS=0
WANT=" ${*:-T1 T2 T3 T4 T5 T6} "

report() { # name, expected, actual
  if [ "$2" = "$3" ]; then echo "PASS $1"; else echo "FAIL $1: expected '$2' got '$3'"; FAILS=$((FAILS + 1)); fi
}
want() { case "$WANT" in *" $1 "*) return 0 ;; esac; return 1; }
# Each check runs in its own sandbox, usually inside a subshell, so the list of them lives in a file that is emptied on exit.
SANDBOXES=$(mktemp "${TMPDIR:-/tmp}/lightwell-${0##*/}.XXXXXX")
trap 'while read -r d; do [ -n "$d" ] && rm -rf "${d:?}"; done < "$SANDBOXES"; rm -f "$SANDBOXES"' EXIT
sandbox() { . scripts/sandbox.sh; echo "$LW_SANDBOX" >> "$SANDBOXES"; }
zero_fail() { rg -o '^ *0 fail' | sed 's/^ *//'; }

[ -x dist/taste ] || scripts/build.sh >/dev/null
[ -x dist/lightwell-vision ] || scripts/build-swift.sh >/dev/null

if want T1; then
  report "T1 transcribe the fixture on the device" "true/true" "$(dist/lightwell-vision transcribe tests/fixtures/audio/voice.m4a | jq -r '(.text|ascii_downcase|contains("dusk light")), .on_device' | paste -sd/ -)"
  report "T1 voice tests" "0 fail" "$(bun test tests/e2e/voice.test.ts 2>&1 | zero_fail)"
fi

if want T2; then
  (
    sandbox
    U=$(dist/taste add tests/fixtures/audio/voice.m4a --wait --json | jq -r .uid)
    report "T2 type" "true" "$(dist/taste get "$U" --json | jq -r '.type|test("^(audio|voice)$")')"
    report "T2 transcript in the body" "1" "$(dist/taste get "$U" --body | rg -ic 'dusk light')"
    report "T2 retrieval by the spoken words" "true" "$(dist/taste search "dusk light game menu" --json | jq -r --arg u "$U" '.results[0].uid == $u')"
  ) || FAILS=$((FAILS + 1))
fi

if want T3; then
  report "T3 phone inbox tests" "0 fail" "$(bun test tests/e2e/phone-inbox.test.ts 2>&1 | zero_fail)"
  (
    sandbox
    report "T3 doctor phone status" "true" "$(dist/taste doctor --json | jq -r '.phone_inbox.status|test("^(ok|missing|blocked)$")')"
    report "T3 doctor phone status with a folder set" "ok" "$(mkdir -p "$TASTE_STATE/phone" && TASTE_PHONE_INBOX="$TASTE_STATE/phone" dist/taste doctor --json | jq -r '.phone_inbox.status')"
  ) || FAILS=$((FAILS + 1))
fi

if want T4; then
  report "T4 recipe lint" "recipe PASS inputs=URLs,Text,Images,Media,Safari web pages" "$(bun scripts/recipe-lint.ts integrations/ios/README.md)"
  report "T4 recipe lint tests" "0 fail" "$(bun test tests/unit/recipe-lint.test.ts 2>&1 | zero_fail)"
fi

if want T5; then
  (
    sandbox
    report "T5 raindrop imported" "5" "$(TASTE_NET=deny dist/taste import tests/fixtures/import/raindrop.csv --from raindrop-csv --json | jq -r '.imported')"
    report "T5 raindrop meta skipped, net denied" "5" "$(dist/taste list --json | jq -r '[.items[]|select(.enrich.stages.meta == "skip:net-denied")]|length')"
    report "T5 no network call" "0" "$(dist/taste stats --json | jq -r .net_calls_total)"
  ) || FAILS=$((FAILS + 1))
  (
    sandbox
    report "T5 pocket imported" "5" "$(TASTE_NET=deny dist/taste import tests/fixtures/import/pocket.csv --from pocket-csv --json | jq -r '.imported')"
    report "T5 pocket meta skipped, net denied" "5" "$(dist/taste list --json | jq -r '[.items[]|select(.enrich.stages.meta == "skip:net-denied")]|length')"
  ) || FAILS=$((FAILS + 1))
  report "T5 importer tests" "0 fail" "$(bun test tests/unit/import-csv.test.ts tests/e2e/import-csv.test.ts 2>&1 | zero_fail)"
fi

if want T6; then
  home_before=$([ -e "$HOME/Taste" ] && echo present || echo absent)
  line=$(scripts/seed-real.sh --sandbox 2>&1 | tail -1)
  report "T6 seed-real rehearsal in a sandbox" "seed-real: frames=33 doctor=0 source_unchanged=true SEED notes PASS" "$line"
  report "T6 the real library was not created or touched by it" "$home_before" "$([ -e "$HOME/Taste" ] && echo present || echo absent)"
  report "T6 no test launchd job left" "0" "$(launchctl list 2>/dev/null | rg -c 'lightwell\.daemon\.test' || echo 0)"
fi

if [ "$FAILS" = 0 ]; then echo "M7 ACCEPTANCE PASS"; else echo "M7 ACCEPTANCE FAIL ($FAILS)"; exit 1; fi
