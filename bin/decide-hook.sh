#!/bin/sh
# Claude Code hook for `decide deliver` (owner 10 Dec). Does not depend on PATH: finds node itself, runs
# decide.cjs deliver with the hook's stdin, and on failure appends one line to deliver.log. Always exits 0.
dir=$(cd "$(dirname "$0")" 2>/dev/null && pwd)
root="${DECIDE_DIR:-$HOME/.claude/decisions}"
log() { mkdir -p "$root" 2>/dev/null; printf '%s decide-hook: %s\n' "$(date '+%Y-%m-%dT%H:%M:%S')" "$1" >> "$root/deliver.log" 2>/dev/null; }

node=""
for c in "$HOME/.nvm/versions/node/$(cat "$HOME/.nvm/alias/default" 2>/dev/null | tr -d '[:space:]')/bin/node" \
         "$(ls -d "$HOME"/.nvm/versions/node/*/bin/node 2>/dev/null | sort -V | tail -1)" \
         /opt/homebrew/bin/node /usr/local/bin/node; do
  [ -n "$c" ] && [ -x "$c" ] && { node="$c"; break; }
done
[ -z "$node" ] && node=$(command -v node 2>/dev/null)
[ -z "$node" ] && { log "node not found"; exit 0; }
[ -f "$dir/decide.cjs" ] || { log "decide.cjs not found next to $0"; exit 0; }

err=$(mktemp 2>/dev/null) || err=/dev/null
"$node" "$dir/decide.cjs" deliver 2>"$err"
rc=$?
if [ "$rc" -ne 0 ]; then log "exit $rc: $(head -c 300 "$err" | tr '\n' ' ')"; fi
[ "$err" != /dev/null ] && rm -f "$err"
exit 0
