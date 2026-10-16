#!/usr/bin/env bash
# Spike S7b (risk A10): can the launchd-started `taste` read the iCloud Drive inbox without a privacy dialog?
#
#   scripts/spikes/s7b-icloud.sh           prints what the check does and exits 2 (PENDING). It touches nothing.
#   scripts/spikes/s7b-icloud.sh --owner   run it with the owner at the Mac: macOS may show ONE dialog ("taste would like to
#                                          access files in your iCloud Drive"); answer Allow. It starts a temporary launchd job
#                                          that runs `taste doctor --json` with no TASTE_* variables (so the default iCloud
#                                          folder is the one probed), reads .phone_inbox.status, then removes the job.
#
# Result line: `S7b status=ok|missing|blocked`. ok or missing means the folder could be looked at (missing = the Shortcut has not
# created `Lightwell Inbox` yet); blocked means macOS refused: grant Full Disk Access to dist/taste once, or set phone_inbox in
# config.json to a folder outside iCloud Drive. Set S7B_DIR=<folder> to rehearse the mechanics on any other folder.
set -uo pipefail

ROOT="$(cd "$(dirname "${BASH_SOURCE[0]}")/../.." && pwd)"
TASTE="$ROOT/dist/taste"
LABEL="com.lightwell.spike.s7b"

if [[ "${1:-}" != "--owner" ]]; then
  sed -n '2,12p' "$0" | sed 's/^# \{0,1\}//'
  echo "S7b PENDING: run with --owner when you are at the Mac"
  exit 2
fi
[[ -x "$TASTE" ]] || { echo "S7b: $TASTE is missing, run scripts/build.sh first"; exit 2; }

T="$(mktemp -d "${TMPDIR:-/tmp}/lw-s7b.XXXXXX")"
PLIST="$T/$LABEL.plist"
cleanup() {
  launchctl bootout "gui/$(id -u)/$LABEL" >/dev/null 2>&1
  rm -rf "$T"
}
trap cleanup EXIT

ENVBLOCK=""
if [[ -n "${S7B_DIR:-}" ]]; then
  ENVBLOCK="<key>EnvironmentVariables</key><dict><key>TASTE_PHONE_INBOX</key><string>$S7B_DIR</string></dict>"
fi
cat > "$PLIST" <<EOF
<?xml version="1.0" encoding="UTF-8"?>
<!DOCTYPE plist PUBLIC "-//Apple//DTD PLIST 1.0//EN" "http://www.apple.com/DTDs/PropertyList-1.0.dtd">
<plist version="1.0"><dict>
<key>Label</key><string>$LABEL</string>
<key>ProgramArguments</key><array><string>$TASTE</string><string>doctor</string><string>--json</string></array>
$ENVBLOCK
<key>RunAtLoad</key><true/>
<key>StandardOutPath</key><string>$T/out.json</string>
<key>StandardErrorPath</key><string>$T/err.txt</string>
</dict></plist>
EOF

launchctl bootout "gui/$(id -u)/$LABEL" >/dev/null 2>&1
launchctl bootstrap "gui/$(id -u)" "$PLIST" || { echo "S7b FAIL launchctl could not load the temporary job"; exit 1; }
echo "S7b: temporary job $LABEL started; if macOS asks about iCloud Drive, answer Allow (waiting up to 60 s)"
for _ in $(seq 1 120); do
  [[ -s "$T/out.json" ]] && jq -e . "$T/out.json" >/dev/null 2>&1 && break
  sleep 0.5
done
if ! jq -e . "$T/out.json" >/dev/null 2>&1; then
  echo "S7b FAIL no result from the job within 60 s: $(head -c 300 "$T/err.txt" 2>/dev/null)"
  exit 1
fi
status=$(jq -r '.phone_inbox.status' "$T/out.json")
echo "S7b path=$(jq -r '.phone_inbox.path' "$T/out.json")"
echo "S7b detail=$(jq -r '.phone_inbox.detail' "$T/out.json")"
echo "S7b status=$status"
[[ "$status" == "ok" || "$status" == "missing" ]] && exit 0
exit 1
