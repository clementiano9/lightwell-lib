# Source this file: `. scripts/sandbox.sh`. Gives the shell a fresh, isolated Lightwell world.
# LW_SANDBOX_ROOT picks where the temp dirs live (default: $TMPDIR or /tmp).
if [ -n "${BASH_SOURCE:-}" ]; then _lw_src="${BASH_SOURCE[0]}"; else _lw_src="$0"; fi
LW_ROOT=$(cd "$(dirname "$_lw_src")/.." && pwd)
export LW_ROOT
_lw_base="${LW_SANDBOX_ROOT:-${TMPDIR:-/tmp}}"
_lw_base="${_lw_base%/}"
mkdir -p "$_lw_base"
_lw_tmp=$(mktemp -d "$_lw_base/lightwell-sbx.XXXXXX")
export LW_SANDBOX="$_lw_tmp"
export TASTE_HOME="$_lw_tmp/lib"
export TASTE_STATE="$_lw_tmp/state"
export TASTE_CACHE="$_lw_tmp/cache"
export TASTE_LOGS="$_lw_tmp/logs"
export FAKE_HOME="$_lw_tmp/home"
mkdir -p "$TASTE_HOME" "$TASTE_STATE" "$TASTE_CACHE" "$TASTE_LOGS" "$FAKE_HOME"
TASTE_PORT=$(bun -e 'import{createServer}from"node:net";const s=createServer();s.listen(0,"127.0.0.1",()=>{console.log(s.address().port);s.close()})')
export TASTE_PORT
export TASTE_DAEMON_LABEL=com.lightwell.daemon.test
case ":$PATH:" in
  *":$LW_ROOT/dist:"*) ;;
  *) export PATH="$LW_ROOT/dist:$PATH" ;;
esac
unset _lw_src _lw_base _lw_tmp
cd "$LW_ROOT" || return 1
