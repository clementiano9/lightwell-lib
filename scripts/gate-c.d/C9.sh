#!/bin/bash
# Gate C check C9: phone inbox tests and the doctor phone status (M7-T3). Prints one line, PASS|FAIL|SKIP <detail> (scripts/gate-c.sh reads the last line).
ROOT=$(cd "$(dirname "${BASH_SOURCE[0]}")/../.." && pwd)
cd "$ROOT" || exit 1
out=$(scripts/m7-acceptance.sh T3 2>&1)
if [ $? -eq 0 ]; then echo "PASS phone inbox tests 0 fail; doctor reports phone_inbox.status (ok, missing or blocked). A real phone share is PENDING (owner)"
else echo "FAIL $(printf '%s\n' "$out" | rg '^FAIL' | head -3 | tr '\n' ' ')"; fi
