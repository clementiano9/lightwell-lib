#!/bin/bash
# Gate C check C6: Lightwell.app capture and the removed screenshot-inbox flag (M6-T5, M6-T7). Prints one line, PASS|FAIL|SKIP <detail> (scripts/gate-c.sh reads the last line).
ROOT=$(cd "$(dirname "${BASH_SOURCE[0]}")/../.." && pwd)
cd "$ROOT" || exit 1
out=$(scripts/m6-acceptance.sh T5 T7 2>&1)
if [ $? -eq 0 ]; then echo "PASS app self-test, simulated keep under 300 ms, failure mark, no forbidden symbols, ad-hoc or local-identity signature; --screenshot-inbox is a usage error and leaves a test defaults domain untouched (region drag PENDING owner)"
else echo "FAIL $(printf '%s\n' "$out" | rg '^FAIL' | head -3 | tr '\n' ' ')"; fi
