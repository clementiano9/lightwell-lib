#!/bin/bash
# Gate C check C7: Raycast script and Finder workflow (M6-T6). Prints one line, PASS|FAIL|SKIP <detail> (scripts/gate-c.sh reads the last line).
ROOT=$(cd "$(dirname "${BASH_SOURCE[0]}")/../.." && pwd)
cd "$ROOT" || exit 1
out=$(scripts/m6-acceptance.sh T6 2>&1)
if [ $? -eq 0 ]; then echo "PASS Raycast script keeps with 'kept · fresh', Finder workflow plist is valid and a run is recorded as captured_via finder"
else echo "FAIL $(printf '%s\n' "$out" | rg '^FAIL' | head -3 | tr '\n' ' ')"; fi
