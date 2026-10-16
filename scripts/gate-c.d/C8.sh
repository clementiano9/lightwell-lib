#!/bin/bash
# Gate C check C8: transcription and voice retrieval (M7-T1, M7-T2). Prints one line, PASS|FAIL|SKIP <detail> (scripts/gate-c.sh reads the last line).
ROOT=$(cd "$(dirname "${BASH_SOURCE[0]}")/../.." && pwd)
cd "$ROOT" || exit 1
out=$(scripts/m7-acceptance.sh T1 T2 2>&1)
if [ $? -eq 0 ]; then echo "PASS on-device transcript contains 'dusk light'; the voice note is found by its words and ranks first"
else echo "FAIL $(printf '%s\n' "$out" | rg '^FAIL' | head -3 | tr '\n' ' ')"; fi
