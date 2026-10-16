#!/bin/bash
# Shared by scripts/gate-a.sh and scripts/gate-b.sh (PLAN section 11). Source it; it runs nothing by itself.
#
# A check is a function that prints, as its last line, `PASS <detail>`, `FAIL <detail>` or `SKIP <reason>`. `run_check <id> <fn>`
# turns that into `CHECK <id> PASS|FAIL|SKIP <detail>`. Everything a check prints before its last line goes to the gate log.
# No gate calls the codex CLI: the owner has blocked it, so the checks that need it are SKIPs.

export LW_SLOW=1
unset LW_ALLOW_CODEX

LIB_DIR=$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)
ROOT=$(cd "$LIB_DIR/.." && pwd)
cd "$ROOT" || exit 1
TASTE="$ROOT/dist/taste"
FAILS=0
ONLY=""
NO_BUILD=0
NO_LIVE=0
GATE_LOG=$(mktemp "${TMPDIR:-/tmp}/lightwell-gate.XXXXXX")

# Every sandbox and daemon a check makes is written here by the check's own subshell, so the gate can remove them from the
# outside. An EXIT trap set inside a pipeline subshell is not reliable; this list is.
LW_REGISTRY=$(mktemp "${TMPDIR:-/tmp}/lightwell-gate-reg.XXXXXX")
export LW_REGISTRY

lw_register() { # kind value: kind is pid, dir or launchd (a test label)
  [ -n "${LW_REGISTRY:-}" ] && echo "$1 $2" >> "$LW_REGISTRY"
  return 0
}

lw_reap() { # stops every daemon and removes every sandbox registered so far
  [ -n "${LW_REGISTRY:-}" ] && [ -s "$LW_REGISTRY" ] || return 0
  local kind value
  while read -r kind value; do
    case "$kind" in
      pid) kill "$value" 2>/dev/null ;;
      launchd) case "$value" in *.test | *.test.*) launchctl bootout "gui/$(id -u)/$value" >/dev/null 2>&1 ;; esac ;;
    esac
  done < "$LW_REGISTRY"
  sleep 0.3
  while read -r kind value; do
    case "$kind" in
      pid) if ps -p "$value" -o command= 2>/dev/null | rg -q 'daemon run'; then kill -9 "$value" 2>/dev/null; fi ;;
      dir) [ -n "$value" ] && rm -rf "${value:?}" ;;
    esac
  done < "$LW_REGISTRY"
  : > "$LW_REGISTRY"
}

lw_finish_cleanup() { lw_reap; rm -f "$LW_REGISTRY"; }
trap lw_finish_cleanup EXIT
trap 'exit 130' INT
trap 'exit 143' TERM

gate_args() {
  while [ $# -gt 0 ]; do
    case "$1" in
      --only) ONLY=",$2,"; shift ;;
      --no-build) NO_BUILD=1 ;;
      --no-live) NO_LIVE=1 ;;
      *) echo "usage: $0 [--only ID[,ID...]] [--no-build] [--no-live]" >&2; exit 2 ;;
    esac
    shift
  done
}

selected() { # id: an id like A5-search runs when A5-search or A5 is named
  [ -z "$ONLY" ] && return 0
  case "$ONLY" in *",$1,"* | *",${1%%-*},"*) return 0 ;; esac
  return 1
}

check() { # id result detail
  echo "CHECK $1 $2 $3"
  [ "$2" = FAIL ] && FAILS=$((FAILS + 1))
  return 0
}

run_check() { # id function
  selected "$1" || return 0
  local line
  line=$("$2" 2>>"$GATE_LOG" | tee -a "$GATE_LOG" | tail -n 1)
  lw_reap
  case "$line" in
    PASS* | FAIL* | SKIP*) check "$1" "${line%% *}" "${line#* }" ;;
    *) check "$1" FAIL "unexpected output: $line" ;;
  esac
}

finish() { # letter
  echo "log: $GATE_LOG"
  if [ "$FAILS" = 0 ]; then echo "GATE $1 PASS"; else echo "GATE $1 FAIL"; exit 1; fi
}

build_all() { # also builds the vision helper when it is missing
  if [ "$NO_BUILD" = 1 ]; then return 0; fi
  "$ROOT/scripts/build.sh" || { check build FAIL "scripts/build.sh failed"; echo "GATE ${1:-?} FAIL"; exit 1; }
  if [ ! -x "$ROOT/dist/lightwell-vision" ] || [ -n "$(find "$ROOT/swift/vision" -type f -newer "$ROOT/dist/lightwell-vision" 2>/dev/null | head -n 1)" ]; then
    "$ROOT/scripts/build-swift.sh" >/dev/null 2>&1 || check build-swift FAIL "scripts/build-swift.sh failed"
  fi
}

# Comparisons collect into $bad so one check can report every difference.
bad=""
expect() { # name expected actual
  if [ "$2" != "$3" ]; then bad="$bad${bad:+; }$1: expected '$2' got '$3'"; fi
}
verdict() { # detail printed when nothing differed
  if [ -z "$bad" ]; then echo "PASS $1"; else echo "FAIL $bad"; fi
}

# The count printed on a bun test summary line such as " 12 skip"; 0 when the line is absent.
count_of() { # output word
  local n; n=$(printf '%s\n' "$1" | rg -o "^ *([0-9]+) $2\$" -r '$1' | tail -n 1)
  echo "${n:-0}"
}

# A fresh sandbox for the rest of the calling function (which must run in a subshell, as run_check does). Removed on exit.
use_sandbox() {
  . "$ROOT/scripts/sandbox.sh" || return 1
  lw_register dir "$LW_SANDBOX"
  trap 'if [ -n "${DPID:-}" ]; then kill "$DPID" 2>/dev/null; fi; rm -rf "${LW_SANDBOX:?}"' EXIT
}

start_daemon() { # starts `taste daemon run` in the sandbox and waits for /health
  "$TASTE" daemon run >>"$TASTE_LOGS/gate-daemon.out" 2>&1 &
  DPID=$!
  lw_register pid "$DPID"
  for _ in $(seq 1 50); do
    [ "$(curl -s -o /dev/null -w '%{http_code}' "http://127.0.0.1:$TASTE_PORT/health")" = 200 ] && return 0
    sleep 0.2
  done
  return 1
}
