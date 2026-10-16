#!/usr/bin/env bash
# Spike S10 (risk A11): does an unpacked extension with a manifest `key`, talking to the native host, behave in branded Chrome
# the way it does in Chrome for Testing? Branded Chrome 137+ ignores --load-extension, so the last step is the owner's.
#
#   scripts/spikes/s10-host-roundtrip.sh           automated: the host round trip in Chrome for Testing, in a sandbox
#   scripts/spikes/s10-host-roundtrip.sh --owner   prints the three owner steps and remembers the time
#   scripts/spikes/s10-host-roundtrip.sh --check   after the owner's click: is there a frame captured via extension since then?
#
# Only --owner and --check touch the real library, and only to read it (`taste list`).
set -uo pipefail

ROOT="$(cd "$(dirname "${BASH_SOURCE[0]}")/../.." && pwd)"
STAMP="${TMPDIR:-/tmp}/lightwell-s10-start"

case "${1:-}" in
  --owner)
    date '+%Y-%m-%dT%H:%M:%S' > "$STAMP"
    cat <<EOF
S10 owner steps (branded Google Chrome, your real profile; about two minutes):
  1. Install the native host for your Chrome profile:
       $ROOT/dist/taste install chrome
     This writes ~/.local/bin/taste-native-host and
     ~/Library/Application Support/Google/Chrome/NativeMessagingHosts/com.lightwell.taste.json (a backup is kept, uninstall reverses it).
  2. In Chrome open chrome://extensions, turn on Developer mode, choose Load unpacked, and select:
       $ROOT/extension
     The extension id shown must be mbjodkhiacincepcafhanbdbcioighma (it comes from the key in manifest.json).
  3. Open any web page and click the Lightwell toolbar icon (or press Ctrl+Shift+L, or right-click and choose Keep page).
     Expect: a small tile at the bottom right of the page saying "kept · fresh".
Then run: scripts/spikes/s10-host-roundtrip.sh --check
EOF
    exit 2
    ;;
  --check)
    if [[ ! -f "$STAMP" ]]; then echo "S10 PENDING: run --owner first"; exit 2; fi
    SINCE=$(<"$STAMP")
    FOUND=$("$ROOT/dist/taste" list --json --limit 20 2>/dev/null | jq -r --arg since "$SINCE" '[.items[] | select(.captured_via == "extension") | select(.captured_at[0:19] >= $since)] | length')
    if [[ "${FOUND:-0}" -ge 1 ]]; then echo "S10 PASS branded Chrome: $FOUND frame(s) captured via extension since the owner step"; exit 0; fi
    echo "S10 PENDING: no frame captured via extension since the owner step (is the extension id mbjodkhiacincepcafhanbdbcioighma, and did the tile appear?)"
    exit 2
    ;;
esac

[[ -x "$ROOT/dist/taste" ]] || "$ROOT/scripts/build.sh"
cd "$ROOT" || exit 1
OUT=$(node --test --test-name-pattern='the extension id is the one|keepPage: a frame with the page URL|host unreachable' tests/ui/extension.test.mjs 2>&1)
PASS=$(printf '%s\n' "$OUT" | rg '^# pass ' | rg -o '[0-9]+')
FAIL=$(printf '%s\n' "$OUT" | rg '^# fail ' | rg -o '[0-9]+')
if [[ "${FAIL:-1}" == "0" && "${PASS:-0}" -ge 3 ]]; then
  echo "S10 automated PASS: Chrome for Testing, unpacked extension with key, real wrapper and host, round trip and offline-host recovery ($PASS checks)"
  echo "S10 branded Chrome: PENDING (owner). Run: scripts/spikes/s10-host-roundtrip.sh --owner"
  exit 0
fi
printf '%s\n' "$OUT" | tail -30
echo "S10 automated FAIL"
exit 1
