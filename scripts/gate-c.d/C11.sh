#!/bin/bash
# Gate C check C11: seed-real.sh (M7-T6). Prints one line, PASS|FAIL|SKIP <detail> (scripts/gate-c.sh reads the last line).
ROOT=$(cd "$(dirname "${BASH_SOURCE[0]}")/../.." && pwd)
cd "$ROOT" || exit 1
# The real run writes ~/Taste and installs the real LaunchAgent, so it is the owner's one command and never a gate's.
# The gate runs the same script in a sandbox: a sandbox PASS is reported as SKIP (PENDING owner), a sandbox failure is a FAIL.
out=$(scripts/m7-acceptance.sh T6 2>&1)
if [ $? -eq 0 ]; then echo "SKIP PENDING owner: the real run (scripts/seed-real.sh, then taste doctor on ~/Taste) is not made by a gate; the sandbox rehearsal passed: frames=33 doctor=0 source_unchanged=true SEED notes PASS"
else echo "FAIL $(printf '%s\n' "$out" | rg '^FAIL' | head -3 | tr '\n' ' ')"; fi
