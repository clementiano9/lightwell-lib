#!/bin/bash
# Runs the IMPLEMENTATION_PLAN acceptance commands of M1-T2 .. M1-T13, each from a fresh sandbox, and prints one line per task.
#   scripts/m1-acceptance.sh            all tasks (needs dist/taste and dist/lightwell-vision; run scripts/build.sh first)
#   scripts/m1-acceptance.sh T5 T7      only these tasks
# Exit 0 only when every selected task printed PASS.
set -u
ROOT=$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)
cd "$ROOT" || exit 1
FAILS=0
WANT=" ${*:-T2 T3 T4 T5 T6 T7 T8 T9 T10 T11 T12 T13} "

report() { # name, expected, actual
  if [ "$2" = "$3" ]; then echo "PASS $1"; else echo "FAIL $1: expected '$2' got '$3'"; FAILS=$((FAILS + 1)); fi
}
want() { case "$WANT" in *" $1 "*) return 0 ;; esac; return 1; }
# Each check runs in its own sandbox, usually inside a subshell, so the list of them lives in a file that is emptied on exit.
SANDBOXES=$(mktemp "${TMPDIR:-/tmp}/lightwell-${0##*/}.XXXXXX")
trap 'while read -r d; do [ -n "$d" ] && rm -rf "${d:?}"; done < "$SANDBOXES"; rm -f "$SANDBOXES"' EXIT
sandbox() { . scripts/sandbox.sh; echo "$LW_SANDBOX" >> "$SANDBOXES"; }
trimmed() { tr -d ' \n'; }

if want T2; then
  out=$(scripts/make-fixtures.sh && (cd tests/fixtures && shasum -a 256 -c SHA256SUMS --quiet) && test -s tests/fixtures/audio/voice.m4a && echo fixtures-ok)
  report "T2 fixtures" "fixtures-ok" "$out"
fi

if want T3; then
  (
    sandbox
    U=$(dist/taste add tests/fixtures/images/text-menu.png --json | jq -r .uid)
    got=$(TASTE_VISION=/nonexistent PATH=/usr/bin:/bin dist/taste enrich --uid "$U" --json | jq -r '.stages.ocr, .stages.palette, .stages.thumb, .done' | paste -sd/ -)
    report "T3 degraded run" "skip:missing-lightwell-vision/skip:missing-magick/ok/true" "$got"
    report "T3 state developing" "developing" "$(dist/taste get "$U" --json | jq -r .state)"
    dist/taste reindex --enrich-missing >/dev/null
    report "T3 enrich-missing" "ok" "$(dist/taste get "$U" --json | jq -r .enrich.stages.ocr)"
  ) || FAILS=$((FAILS + 1))
fi

if want T4; then report "T4 meta tests" "0 fail" "$(bun test tests/e2e/meta.test.ts 2>&1 | rg -o '^ *0 fail' | sed 's/^ *//')"; fi

if want T5; then
  (
    sandbox
    U=$(dist/taste add tests/fixtures/images/sample.avif --wait --json | jq -r .uid)
    side=$(sips -g pixelWidth -g pixelHeight "$TASTE_HOME/$(dist/taste get "$U" --json | jq -r .assets.thumb)" | rg -o '\d+$' | sort -n | tail -1)
    report "T5 avif thumb <= 640" "ok" "$([ "$side" -le 640 ] && echo ok || echo "$side")"
    V=$(dist/taste add tests/fixtures/video/cuts.mp4 --wait --json | jq -r .uid)
    report "T5 video keyframes" "true" "$(dist/taste get "$V" --json | jq '.assets.extra|length >= 2')"
    G=$(dist/taste add tests/fixtures/images/gps.jpg --wait --json | jq -r .uid)
    report "T5 no GPS in thumb" "0" "$(exiftool -s3 -GPSLatitude "$TASTE_HOME/$(dist/taste get "$G" --json | jq -r .assets.thumb)" | wc -c | trimmed)"
  ) || FAILS=$((FAILS + 1))
fi

if want T6; then report "T6 light tests" "0 fail" "$(bun test tests/unit/light.test.ts 2>&1 | rg -o '^ *0 fail' | sed 's/^ *//')"; fi

if want T7; then
  (
    sandbox
    U=$(dist/taste add tests/fixtures/images/text-menu.png --wait --json | jq -r .uid)
    report "T7 text seen" "1" "$(dist/taste get "$U" --body | rg -ic 'grainy dusk menu')"
    W=$(dist/taste add tests/fixtures/images/wordmark.png --wait --json | jq -r .uid)
    report "T7 wordmark tag" "true" "$(dist/taste get "$W" --json | jq '.tags|index("wordmark") != null')"
  ) || FAILS=$((FAILS + 1))
fi

if want T8; then
  (
    sandbox
    for f in dusk-grain cool-clean rose-flat night vivid; do dist/taste add tests/fixtures/images/$f.png --wait >/dev/null; done
    S=$(dist/taste add tests/fixtures/images/dusk-grain-small.png --wait --json | jq -r .uid)
    report "T8 look-alike" "dusk grain" "$(dist/taste search --like "$S" --json | jq -r '.results[0].title')"
  ) || FAILS=$((FAILS + 1))
fi

if want T9; then report "T9 tags tests" "0 fail" "$(bun test tests/unit/tags.test.ts 2>&1 | rg -o '^ *0 fail' | sed 's/^ *//')"; fi

if want T10; then
  report "T10 rank tests" "0 fail" "$(bun test tests/unit/rank.test.ts 2>&1 | rg -o '^ *0 fail' | sed 's/^ *//')"
  line=$(bun scripts/bench-search.ts --frames 5000 | tail -1)
  echo "     $line"
  report "T10 search p95" "PASS" "$(echo "$line" | rg -o 'PASS|FAIL')"
fi

if want T11; then report "T11 queue tests" "0 fail" "$(bun test tests/e2e/queue.test.ts 2>&1 | rg -o '^ *0 fail' | sed 's/^ *//')"; fi

if want T12; then
  (
    sandbox
    export TASTE_NET=deny
    for f in tests/fixtures/images/*.png tests/fixtures/audio/voice.m4a tests/fixtures/video/cuts.mp4; do dist/taste add "$f" --wait >/dev/null; done
    report "T12 net calls" "0" "$(dist/taste stats --json | jq .net_calls_total)"
    report "T12 all done" "0" "$(dist/taste list --json --limit 100 | jq '[.items[]|select(.enrich.done != true)]|length')"
    report "T12 only net/fetch.ts" "0" "$(rg -n 'fetch\(' src | rg -v '^src/net/fetch.ts' | wc -l | trimmed)"
  ) || FAILS=$((FAILS + 1))
fi

if want T13; then
  for mode in notes bare; do
    last=$(bun scripts/seed-test.ts --mode $mode | tail -1)
    report "T13 seed $mode" "SEED $mode PASS" "$last"
  done
fi

echo "failures: $FAILS"
exit $((FAILS > 0))
