#!/bin/sh
# Compiles the taste CLI into dist/taste. The running daemon executes dist/taste, so it is built as dist/taste.new and moved into place.
set -eu
ROOT=$(cd "$(dirname "$0")/.." && pwd)
. "$ROOT/scripts/lib-sign.sh"
mkdir -p "$ROOT/dist"
cd "$ROOT"
NEW="dist/taste.new"
trap 'rm -f "$ROOT/$NEW"' EXIT
rm -f "$NEW"
bun build --compile --minify src/cli/main.ts --outfile "$NEW" >/dev/null
lw_sign "$NEW" com.lightwell.taste
"$NEW" --version >/dev/null
mv -f "$NEW" dist/taste
