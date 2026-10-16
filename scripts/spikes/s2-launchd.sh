#!/usr/bin/env bash
# Runs the S2 spike binary as a temporary launchd job and removes it. Usage: s2-launchd.sh <binary> <analyzer|sfspeech> <audio>
set -euo pipefail

BIN="$1"; ENGINE="$2"; AUDIO="$3"
LABEL=com.lightwell.spike.s2
WORK="$(mktemp -d)"
PLIST="$WORK/$LABEL.plist"
DOMAIN="gui/$(id -u)"

cat > "$PLIST" <<PL
<?xml version="1.0" encoding="UTF-8"?>
<!DOCTYPE plist PUBLIC "-//Apple//DTD PLIST 1.0//EN" "http://www.apple.com/DTDs/PropertyList-1.0.dtd">
<plist version="1.0"><dict>
  <key>Label</key><string>$LABEL</string>
  <key>ProgramArguments</key><array><string>$BIN</string><string>$ENGINE</string><string>$AUDIO</string></array>
  <key>RunAtLoad</key><true/>
  <key>StandardOutPath</key><string>$WORK/out.txt</string>
  <key>StandardErrorPath</key><string>$WORK/err.txt</string>
</dict></plist>
PL

cleanup() { launchctl bootout "$DOMAIN/$LABEL" 2>/dev/null || true; rm -f "$PLIST"; }
trap cleanup EXIT

date '+start %Y-%m-%d %H:%M:%S'
launchctl bootstrap "$DOMAIN" "$PLIST"
for _ in $(seq 1 90); do
  info="$(launchctl print "$DOMAIN/$LABEL" 2>/dev/null || true)"
  [[ "$info" == *"last exit code = (never exited)"* ]] || break
  sleep 1
done
launchctl print "$DOMAIN/$LABEL" 2>/dev/null | rg '^\s*(state =|last exit code|runs =)' || true
echo "--- stdout"; cat "$WORK/out.txt"
echo "--- stderr"; cat "$WORK/err.txt"
date '+end %Y-%m-%d %H:%M:%S'
echo "workdir $WORK"
