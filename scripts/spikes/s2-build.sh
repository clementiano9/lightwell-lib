#!/usr/bin/env bash
# Builds the S2 spike binary with the same embedded Info.plist as lightwell-vision; prints the output path.
set -euo pipefail

ROOT="$(cd "$(dirname "${BASH_SOURCE[0]}")/../.." && pwd)"
OUT="${1:-${TMPDIR:-/tmp}/lightwell-s2/s2-transcribe}"
mkdir -p "$(dirname "$OUT")"

swiftc -O -swift-version 5 -framework Speech -framework AVFoundation \
  -Xlinker -sectcreate -Xlinker __TEXT -Xlinker __info_plist -Xlinker "$ROOT/swift/vision/Info.plist" \
  "$ROOT/scripts/spikes/s2-transcribe.swift" -o "$OUT"
codesign --force --sign - --identifier com.lightwell.vision "$OUT" 2>/dev/null || true
echo "$OUT"
