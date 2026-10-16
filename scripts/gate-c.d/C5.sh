#!/bin/bash
# Gate C check C5: Chrome extension and native host (M6-T1 to T3). Prints one line, PASS|FAIL|SKIP <detail> (scripts/gate-c.sh reads the last line).
# Runs the native-host tests, lints the manifest, and drives the unpacked extension in Chrome for Testing (tests/ui/extension.test.mjs).
# Loading the extension unpacked in the owner's branded Chrome stays PENDING (scripts/spikes/s10-host-roundtrip.sh --owner, then --check).
ROOT=$(cd "$(dirname "${BASH_SOURCE[0]}")/../.." && pwd)
cd "$ROOT" || exit 1
command -v node >/dev/null || { echo "SKIP node is not installed, so the extension cannot be driven"; exit 0; }
bad=""
host=$(bun test tests/e2e/native-host.test.ts 2>&1); code=$?
hostpass=$(printf '%s\n' "$host" | rg -o '^ *([0-9]+) pass' -r '$1' | tail -n 1)
[ "$code" = 0 ] || bad="native-host tests failed"
lint=$(bun scripts/manifest-lint.ts 2>&1 | tail -n 1)
case "$lint" in "MV3 PASS"*) ;; *) bad="$bad${bad:+; }manifest lint: $lint" ;; esac
ext=$(node --test --test-concurrency=1 tests/ui/extension.test.mjs 2>&1)
extfail=$(printf '%s\n' "$ext" | rg -o '^# fail ([0-9]+)' -r '$1' | tail -n 1)
extpass=$(printf '%s\n' "$ext" | rg -o '^# pass ([0-9]+)' -r '$1' | tail -n 1)
[ "${extfail:-x}" = 0 ] || bad="$bad${bad:+; }extension E2E # fail ${extfail:-unknown}"
if [ -z "$bad" ]; then echo "PASS native-host ${hostpass:-0} pass; $lint; extension E2E in Chrome for Testing ${extpass:-0} pass 0 fail (branded Chrome is PENDING owner)"
else echo "FAIL $bad"; fi
