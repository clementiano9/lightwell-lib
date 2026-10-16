#!/bin/bash
# Gate C check C12: design-requirement audit through M7. Prints one line, PASS|FAIL|SKIP <detail> (scripts/gate-c.sh reads the last line).
# A requirement counts as covered only by a test that ran and passed; a node --test file counts only when node ran it.
ROOT=$(cd "$(dirname "${BASH_SOURCE[0]}")/../.." && pwd)
cd "$ROOT" || exit 1
line=$(bun scripts/dr-audit.ts --through M7 2>&1 | tail -n 1)
case "$line" in *" missing=0 "*" PASS") echo "PASS $line" ;; *) echo "FAIL $line" ;; esac
