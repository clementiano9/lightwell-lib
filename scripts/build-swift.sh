#!/usr/bin/env bash
set -euo pipefail

ROOT="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
OUT="${1:-$ROOT/dist/lightwell-vision}"
mkdir -p "$(dirname "$OUT")"

swiftc -O -target "$(uname -m)-apple-macos13.0" \
  -framework Vision -framework NaturalLanguage -framework Speech -framework AppKit \
  -Xlinker -sectcreate -Xlinker __TEXT -Xlinker __info_plist -Xlinker "$ROOT/swift/vision/Info.plist" \
  "$ROOT"/swift/vision/*.swift -o "$OUT"

. "$ROOT/scripts/lib-sign.sh"
lw_sign "$OUT" com.lightwell.vision
echo "built $OUT"
