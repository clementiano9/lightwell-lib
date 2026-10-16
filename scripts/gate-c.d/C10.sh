#!/bin/bash
# Gate C check C10: recipe lint and the CSV importers (M7-T4, M7-T5). Prints one line, PASS|FAIL|SKIP <detail> (scripts/gate-c.sh reads the last line).
ROOT=$(cd "$(dirname "${BASH_SOURCE[0]}")/../.." && pwd)
cd "$ROOT" || exit 1
out=$(scripts/m7-acceptance.sh T4 T5 2>&1)
if [ $? -eq 0 ]; then echo "PASS recipe PASS with the five inputs; Raindrop and Pocket CSV import 5 of 5 with the network denied"
else echo "FAIL $(printf '%s\n' "$out" | rg '^FAIL' | head -3 | tr '\n' ' ')"; fi
