#!/bin/bash
# Runs the IMPLEMENTATION_PLAN acceptance commands of M6-T1 .. M6-T7, each from a fresh sandbox, and prints one line per check.
#   scripts/m6-acceptance.sh            all tasks (needs dist/taste; builds dist/Lightwell.app if missing; T4 takes about 2.5 minutes)
#   scripts/m6-acceptance.sh T3 T5      only these tasks
# Exit 0 only when every selected check printed PASS. The app runs with its real panel, so a tile flashes at the bottom right.
set -u
ROOT=$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)
cd "$ROOT" || exit 1
WANT=" ${*:-T1 T2 T3 T4 T5 T6 T7} "

# Most checks run inside a subshell, so a failure cannot be counted in a variable: each one is appended to a file the exit code reads.
FAILED=$(mktemp "${TMPDIR:-/tmp}/lightwell-${0##*/}-failed.XXXXXX")
report() { # name, expected, actual
  if [ "$2" = "$3" ]; then echo "PASS $1"; else echo "FAIL $1: expected '$2' got '$3'"; echo "$1" >> "$FAILED"; fi
}
# A subshell that dies before its last check (a command not found, an unset variable) is a failure too.
crashed() { echo "FAIL $1: the check stopped early"; echo "$1 stopped early" >> "$FAILED"; }
want() { case "$WANT" in *" $1 "*) return 0 ;; esac; return 1; }
# Each check runs in its own sandbox, usually inside a subshell, so the list of them lives in a file that is emptied on exit.
SANDBOXES=$(mktemp "${TMPDIR:-/tmp}/lightwell-${0##*/}.XXXXXX")
trap 'while read -r d; do [ -n "$d" ] && rm -rf "${d:?}"; done < "$SANDBOXES"; rm -f "$SANDBOXES" "$FAILED"' EXIT
sandbox() { . scripts/sandbox.sh; echo "$LW_SANDBOX" >> "$SANDBOXES"; }
zero_fail() { rg -o '^ *0 fail' | sed 's/^ *//'; }

[ -x dist/taste ] || scripts/build.sh
A="dist/Lightwell.app/Contents/MacOS/Lightwell"
if want T5 && [ ! -x "$A" ]; then scripts/build-app.sh >/dev/null; fi

if want T1; then report "T1 native host tests" "0 fail" "$(bun test tests/e2e/native-host.test.ts 2>&1 | zero_fail)"; fi

if want T2; then
  report "T2 manifest lint" "MV3 PASS permissions=activeTab,contextMenus,nativeMessaging,scripting host_permissions=0 suggested_keys=1" "$(bun scripts/manifest-lint.ts extension/manifest.json)"
  report "T2 message builder tests" "0 fail" "$(bun test tests/unit/ext-message.test.ts 2>&1 | zero_fail)"
fi

if want T3; then
  (
    sandbox
    report "T3 id equals computed id" "true" "$(dist/taste install chrome --home "$FAKE_HOME" --json | jq -r '.extension_id == .computed_from_key')"
    M="$FAKE_HOME/Library/Application Support/Google/Chrome/NativeMessagingHosts/com.lightwell.taste.json"
    report "T3 origin shape" "true" "$(jq -r '.allowed_origins[0]|test("^chrome-extension://[a-p]{32}/$")' "$M")"
    report "T3 host path executable" "exec" "$(test -x "$(jq -r .path "$M")" && echo exec)"
  ) || crashed T3
fi

if want T4; then
  out=$(node --test tests/ui/extension.test.mjs 2>&1)
  report "T4 extension e2e" "# fail 0" "$(printf '%s\n' "$out" | rg '^# fail ')"
  printf '%s\n' "$out" | rg '^# \\?#' | sed 's/^# \\# /  /'
fi

if want T5; then
  (
    sandbox
    # The 300 ms limit is for the resident app, which is already running when a region is kept. A fresh binary pays a one-off
    # first-run cost of 0.8 to 1.2 s, so one throwaway keep comes first and the timed one measures a warm start.
    "$A" --simulate capture-region --file tests/fixtures/images/rose-flat.png >/dev/null
    report "T5 self-test" "hotkey ctrl+cmd+k registered status=0" "$("$A" --self-test)"
    out=$("$A" --simulate capture-region --file tests/fixtures/images/dusk-grain.png)
    report "T5 simulate kept" "true/true" "$(printf '%s' "$out" | jq -r '.kept, (.mark_ms < 300)' | paste -sd/ -)"
    report "T5 captured_via hotkey" "hotkey" "$(dist/taste list --json | jq -r '.items[0].captured_via')"
    report "T5 failure mark" "not kept, retrying" "$(TASTE_TEST_FAIL_ADD=1 "$A" --simulate capture-region --file tests/fixtures/images/night.png | jq -r .mark)"
    # Lightwell.app asks for Screen Recording through CGPreflightScreenCaptureAccess and CGRequestScreenCaptureAccess before its first capture, so those two are allowed.
    report "T5 no forbidden symbols" "0" "$(nm -u "$A" | rg -c 'AXIsProcessTrusted|AXUIElement|CGEventTapCreate|SCShareableContent|CGWindowListCreateImage|NSAppleScript' || echo 0)"
    report "T5 ad-hoc or local identity signature" "1" "$(codesign -dv "dist/Lightwell.app" 2>&1 | rg -c 'Signature=adhoc|Authority=Lightwell Local Signing')"
  ) || crashed T5
fi

if want T6; then
  (
    sandbox
    report "T6 raycast label" "kept · fresh" "$(bash integrations/raycast/keep-in-lightwell.sh "warm dusk idea from raycast")"
    report "T6 raycast via" "raycast" "$(dist/taste list --json | jq -r '.items[0].captured_via')"
    report "T6 workflow plist" "1" "$(plutil -lint "integrations/macos/Keep in Lightwell.workflow/Contents/document.wflow" | rg -c ': OK$')"
    # Skipped: `install finder` no longer writes a Quick Action. The NSServices entry in Lightwell.app replaces it, and
    # tests/e2e/app.test.ts covers that path.
    echo "SKIP T6 finder via: the Finder Quick Action is replaced by NSServices in Lightwell.app"
  ) || crashed T6
fi

if want T7; then
  (
    sandbox
    export TASTE_DEFAULTS_DOMAIN=com.lightwell.test.screencapture
    defaults write "$TASTE_DEFAULTS_DOMAIN" location /tmp/old
    code=0
    dist/taste install hotkey --screenshot-inbox --home "$FAKE_HOME" >/dev/null 2>&1 || code=$?
    report "T7 flag is a usage error" "2" "$code"
    report "T7 defaults untouched" "/tmp/old" "$(defaults read "$TASTE_DEFAULTS_DOMAIN" location)"
    defaults delete "$TASTE_DEFAULTS_DOMAIN"
    rm -f "$HOME/Library/Preferences/$TASTE_DEFAULTS_DOMAIN.plist" # the empty file `defaults delete` leaves; only this test domain's
  ) || crashed T7
fi

FAILS=$(wc -l < "$FAILED" | tr -d ' ')
[ "$FAILS" -eq 0 ] && echo "M6 ACCEPTANCE PASS" || echo "M6 ACCEPTANCE FAIL ($FAILS)"
exit $((FAILS > 0))
