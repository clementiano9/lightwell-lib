#!/usr/bin/env bash
# Runs the M1-T1 acceptance commands from a fresh sandbox; prints PASS/FAIL per check.
set -uo pipefail

ROOT="$(cd "$(dirname "${BASH_SOURCE[0]}")/../.." && pwd)"
cd "$ROOT"
if [[ -f scripts/sandbox.sh ]]; then . scripts/sandbox.sh; else export TASTE_STATE="$(mktemp -d)"; fi
V="$ROOT/dist/lightwell-vision"
IMG="tests/fixtures/images/dusk-grain.png"
[[ -f "$IMG" ]] || IMG="$HOME/ai-projects/design-inspirations/Cosmos iOS 1.png"
fails=0

check() {
  local name="$1" expected="$2" actual="$3"
  if [[ "$actual" == "$expected" ]]; then echo "PASS $name"; else echo "FAIL $name (got '$actual', want '$expected')"; fails=$((fails + 1)); fi
}

check version "lightwell-vision 0.1.0" "$("$V" version)"
"$V" render-text "grainy dusk menu" "$TASTE_STATE/t.png" >/dev/null
check render-ocr true "$("$V" ocr "$TASTE_STATE/t.png" | jq -r '.text|ascii_downcase|contains("grainy dusk menu")')"
check featureprint true "$("$V" featureprint "$IMG" | jq '.dims > 0')"
check embed-text true "$("$V" embed-text "warm dusk light" | jq '.dims > 0')"
"$V" ocr /nonexistent.png >/dev/null; check ocr-missing-exit 3 "$?"
"$V" transcribe x.m4a >/dev/null; check transcribe-stub-exit 5 "$?"
"$V" bogus >/dev/null; check unknown-exit 2 "$?"
check classify true "$("$V" classify "$IMG" | jq '(.labels|length) > 0')"

[[ $fails -eq 0 ]] && echo "ACCEPTANCE PASS" || { echo "ACCEPTANCE FAIL ($fails)"; exit 1; }
