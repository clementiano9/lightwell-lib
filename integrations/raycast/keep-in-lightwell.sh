#!/bin/bash

# Required parameters:
# @raycast.schemaVersion 1
# @raycast.title Keep in Lightwell
# @raycast.mode silent

# Optional parameters:
# @raycast.packageName Lightwell
# @raycast.argument1 { "type": "text", "placeholder": "text or link (empty keeps the clipboard)", "optional": true }

# Keeps a link, a line of text, or a file path. With no argument it keeps the clipboard, which you asked for by running this.
# `taste install raycast` bakes the binary path into the next line; without it the script looks in the usual places.
TASTE_BAKED=""

TASTE="${TASTE_BIN:-$TASTE_BAKED}"
if [ -z "$TASTE" ] && [ -x "$HOME/.local/bin/taste" ]; then TASTE="$HOME/.local/bin/taste"; fi
if [ -z "$TASTE" ]; then TASTE="$(command -v taste || true)"; fi
if [ -z "$TASTE" ] || [ ! -x "$TASTE" ]; then
  echo "not kept: the taste binary was not found"
  exit 1
fi

input="${1:-}"
if [ -z "$input" ]; then input="$(pbpaste 2>/dev/null || true)"; fi
if [ -z "${input//[[:space:]]/}" ]; then
  echo "not kept: nothing to keep"
  exit 1
fi

if [[ "$input" =~ ^https?://[^[:space:]]+$ ]]; then
  out="$("$TASTE" add --via raycast -- "$input" 2>&1)"
elif [ -f "$input" ]; then
  out="$("$TASTE" add --via raycast -- "$input" 2>&1)"
else
  out="$("$TASTE" add --via raycast --text "$input" 2>&1)"
fi
code=$?

if [ $code -eq 0 ]; then
  echo "${out%%  *}"
  exit 0
fi
case "$out" in
  *"not kept, retrying"*) echo "not kept, retrying" ;;
  *) echo "not kept: ${out##*: }" ;;
esac
exit 1
