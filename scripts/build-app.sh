#!/usr/bin/env bash
# Builds "<out-dir>/Lightwell.app" (default dist/): the menu-bar app plus the taste CLI, the vision helper, the web app and the Chrome extension.
# Signs inside-out (vision, taste, app) with the Lightwell identity when usable, else ad-hoc, then verifies the signature.
# It never touches dist/taste, which the running daemon executes. Usage: scripts/build-app.sh [out-dir]
set -euo pipefail

ROOT="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
OUT="${1:-$ROOT/dist}"
mkdir -p "$OUT"
OUT="$(cd "$OUT" && pwd)"
APP="$OUT/Lightwell.app"
STAGE="$OUT/.Lightwell.app.building"
MACOS="$STAGE/Contents/MacOS"

. "$ROOT/scripts/lib-sign.sh"

trap 'rm -rf "$STAGE"' EXIT
rm -rf "$STAGE"
mkdir -p "$MACOS" "$STAGE/Contents/Resources"

cp "$ROOT/swift/app/Info.plist" "$STAGE/Contents/Info.plist"
plutil -lint "$STAGE/Contents/Info.plist" >/dev/null

# Frameworks: AppKit and Carbon (hotkeys), ServiceManagement (login item). CoreGraphics comes in through AppKit.
# The target matches LSMinimumSystemVersion in Info.plist.
SOURCES=("$ROOT"/swift/app/*.swift)
if [ -d "$ROOT/swift/app/Setup" ]; then SOURCES+=("$ROOT"/swift/app/Setup/*.swift); fi
swiftc -O -swift-version 5 -target "$(uname -m)-apple-macos13.0" -framework AppKit -framework Carbon -framework ServiceManagement "${SOURCES[@]}" -o "$MACOS/Lightwell"

# build-swift.sh compiles the vision helper and signs it, so it is signed before taste and the app.
"$ROOT/scripts/build-swift.sh" "$MACOS/lightwell-vision" >/dev/null

(cd "$ROOT" && bun build --compile --minify src/cli/main.ts --outfile "$MACOS/taste.new" >/dev/null)
# Entitlements and the hardened runtime are for a Developer ID identity only; a local identity or ad-hoc signature runs without them.
case "${LIGHTWELL_SIGN_ID:-}" in
  "Developer ID Application"*) lw_sign "$MACOS/taste.new" com.lightwell.taste "$ROOT/scripts/entitlements/taste.plist" ;;
  *) lw_sign "$MACOS/taste.new" com.lightwell.taste ;;
esac
"$MACOS/taste.new" --version >/dev/null
mv -f "$MACOS/taste.new" "$MACOS/taste"

cp -R "$ROOT/app" "$STAGE/Contents/Resources/app"
cp -R "$ROOT/extension" "$STAGE/Contents/Resources/extension"
find "$STAGE/Contents/Resources" -name .DS_Store -delete
# Finder tags and other extended attributes make codesign fail on a resource file.
xattr -cr "$STAGE"

lw_sign "$STAGE" com.lightwell.app
codesign --verify --strict --deep "$STAGE"

rm -rf "$APP"
mv "$STAGE" "$APP"
echo "built $APP"
