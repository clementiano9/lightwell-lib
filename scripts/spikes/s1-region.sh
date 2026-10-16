#!/usr/bin/env bash
# Spike S1 (risk A1). Does /usr/sbin/screencapture, started by an ad-hoc-signed agent that LaunchServices launched,
# capture another app's window pixels without a Screen Recording dialog on this macOS?
#
#   scripts/spikes/s1-region.sh           automated: opens a magenta Chrome for Testing window, the agent captures a
#                                         region over it with `screencapture -x -R` and reports whether magenta came back
#   scripts/spikes/s1-region.sh --owner   needs the owner: the agent runs `screencapture -i`, you drag one region
#                                         over the magenta window within 40 s
#
# Writes only to a temp folder. Shows one Chrome for Testing window for a few seconds.
set -uo pipefail

ROOT="$(cd "$(dirname "${BASH_SOURCE[0]}")/../.." && pwd)"
MODE=auto; [[ "${1:-}" == "--owner" ]] && MODE=interactive
WORK="$(mktemp -d "${TMPDIR:-/tmp}/lightwell-s1.XXXXXX")"
APP="$WORK/Spike S1.app"
RESULT="$WORK/result.json"
CFT="${CHROME_PATH:-$(ls -d "$HOME"/.cache/chrome-for-testing/chrome/*/chrome-mac-arm64/"Google Chrome for Testing.app" 2>/dev/null | tail -1)}"

mkdir -p "$APP/Contents/MacOS"
cat > "$APP/Contents/Info.plist" <<'PLIST'
<?xml version="1.0" encoding="UTF-8"?>
<!DOCTYPE plist PUBLIC "-//Apple//DTD PLIST 1.0//EN" "http://www.apple.com/DTDs/PropertyList-1.0.dtd">
<plist version="1.0"><dict>
<key>CFBundleIdentifier</key><string>com.lightwell.spike.s1</string>
<key>CFBundleName</key><string>Spike S1</string>
<key>CFBundleExecutable</key><string>s1-agent</string>
<key>CFBundlePackageType</key><string>APPL</string>
<key>LSUIElement</key><true/>
</dict></plist>
PLIST
swiftc -O -swift-version 5 -framework AppKit -framework Carbon "$ROOT/scripts/spikes/s1-agent.swift" -o "$APP/Contents/MacOS/s1-agent" || { echo "S1 BLOCKED: swiftc failed"; exit 1; }
codesign --force --sign - --identifier com.lightwell.spike.s1 "$APP" 2>/dev/null
echo "agent: $(codesign -dv "$APP" 2>&1 | rg -o 'Signature=\S+|Identifier=\S+' | tr '\n' ' ')"

CHROME_PID=""
if [[ -n "$CFT" ]]; then
  open -n -a "$CFT" --args --user-data-dir="$WORK/profile" --no-first-run --no-default-browser-check \
    --window-position=120,120 --window-size=900,700 \
    "--app=data:text/html,<body style=margin:0;background:rgb(255,0,255)>"
  # Wait until a capture from this shell sees magenta, so the agent is tested against a window that is really on screen.
  VISIBLE=false
  for _ in $(seq 1 40); do
    /usr/sbin/screencapture -x -R 400,400,200,200 "$WORK/wait.png" 2>/dev/null
    W=$(magick "$WORK/wait.png" -format '%[fx:int(255*p{100,100}.r)] %[fx:int(255*p{100,100}.b)]' info: 2>/dev/null || echo "0 0")
    read -r WR WB <<<"$W"
    if [ "${WR:-0}" -gt 200 ] && [ "${WB:-0}" -gt 200 ]; then VISIBLE=true; break; fi
    sleep 1
  done
  echo "magenta window visible to the launching shell: $VISIBLE"
else
  echo "S1 BLOCKED: no Chrome for Testing found (set CHROME_PATH)"; exit 1
fi

START="$(date '+%Y-%m-%d %H:%M:%S')"
if [[ "$MODE" == "interactive" ]]; then
  echo "OWNER STEP: when the crosshair appears, drag one region over the magenta window within 40 s."
fi
open -n -W "$APP" --args "$RESULT" "$MODE" "400,400,200,200" &
OPENPID=$!
LIMIT=60; [[ "$MODE" == "interactive" ]] && LIMIT=80
for _ in $(seq 1 "$LIMIT"); do [[ -s "$RESULT" ]] && break; sleep 0.5; done
# Control: the same capture from this shell. If it shows magenta, the window was on screen and the display was awake.
/usr/sbin/screencapture -x -R 400,400,200,200 "$WORK/control.png" 2>"$WORK/control.err"
CONTROL=$(magick "$WORK/control.png" -format '%[fx:int(255*p{100,100}.r)] %[fx:int(255*p{100,100}.g)] %[fx:int(255*p{100,100}.b)]' info: 2>/dev/null || echo "none")
kill "$OPENPID" 2>/dev/null
pkill -f "user-data-dir=$WORK/profile" 2>/dev/null
sleep 1

if [[ ! -s "$RESULT" ]]; then echo "S1 PENDING: the agent wrote no result (mode=$MODE)"; exit 2; fi
cat "$RESULT"
echo "--- tccd lines mentioning the spike since $START"
log show --start "$START" --predicate 'process == "tccd" AND eventMessage CONTAINS "com.lightwell.spike.s1"' --style compact 2>/dev/null | tail -n 12

R=$(jq -r '.pixels.center_rgb // [] | "\(.[0]) \(.[1]) \(.[2])"' "$RESULT")
read -r CR CG CB <<<"$R"
MAGENTA=false
if [[ -n "${CR:-}" && "$CR" != "null" ]] && [ "${CR:-0}" -gt 200 ] && [ "${CG:-255}" -lt 60 ] && [ "${CB:-0}" -gt 200 ]; then MAGENTA=true; fi
echo "S1 result: mode=$MODE preflight=$(jq -r .preflight_screen_capture "$RESULT") hotkey_status=$(jq -r .hotkey_status "$RESULT") screencapture_exit=$(jq -r .screencapture_exit "$RESULT") window_pixels_captured=$MAGENTA center_rgb=\"$R\""
echo "control capture from the launching shell: center_rgb=\"$CONTROL\" (magenta is 255 0 255)"
rm -rf "$WORK/profile"
echo "kept for inspection: $WORK"
