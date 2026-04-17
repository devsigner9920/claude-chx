#!/usr/bin/env bash
# PreToolUse hook — minimal deny list for irreversible operations plus an
# activity log entry so the TUI can show what was attempted.
set -euo pipefail
HERE="$(cd "$(dirname "$0")" && pwd)"
# shellcheck source=/dev/null
. "$HERE/_lib.sh"

EVENT="$(_chx_read_stdin)"
[ -z "$EVENT" ] && exit 0

extract() {
  # $1: jq path, $2: default
  local path default val
  path="$1"
  default="${2:-}"
  if _chx_has_jq; then
    val="$(printf '%s' "$EVENT" | jq -r "$path // empty")"
  elif _chx_has_python; then
    val="$(printf '%s' "$EVENT" | python3 -c "import json,sys; d=json.load(sys.stdin);
import functools
def walk(o,p):
  for k in p:
    if isinstance(o,dict): o=o.get(k,'')
    else: return ''
  return o
keys='$path'.lstrip('.').split('.')
print(walk(d,keys) or '')")"
  fi
  [ -z "$val" ] && val="$default"
  printf '%s' "$val"
}

TOOL="$(extract '.tool_name')"
CMD="$(extract '.tool_input.command')"

# Deny list: hard block a small set of obviously destructive commands.
# We deliberately only match *truly unrecoverable* forms. "rm -rf /tmp/foo"
# is fine — we only block "rm -rf /", "rm -rf /*", "rm -rf ~", "rm -rf $HOME",
# and similar root-level wipes.
_chx_is_destructive() {
  local cmd="$1"
  if [[ "$cmd" =~ (^|[[:space:]])rm[[:space:]]+-[rRfF]*[rR][rRfF]*[[:space:]]+(/|/\*|~|\$HOME)([[:space:]]|$) ]]; then
    return 0
  fi
  case "$cmd" in
    *"git reset --hard"*) return 0 ;;
    *"git push --force"*|*"git push -f "*|*"git push -f"$) return 0 ;;
    *"shutdown "*|*"shutdown"$) return 0 ;;
    *"mkfs."*|*"mkfs "*) return 0 ;;
    *":(){ :|:& };:"*) return 0 ;;
    *"dd if=/dev/zero of=/dev/"*) return 0 ;;
  esac
  return 1
}

case "$TOOL" in
  Bash)
    if _chx_is_destructive "$CMD"; then
      if _chx_has_jq; then
        jq -n --arg reason "claude-harness: denied destructive command: $CMD" '{
          hookSpecificOutput: {
            hookEventName: "PreToolUse",
            permissionDecision: "deny",
            permissionDecisionReason: $reason
          }
        }'
      elif _chx_has_python; then
        python3 - "$CMD" <<'PY'
import json, sys
print(json.dumps({
  "hookSpecificOutput": {
    "hookEventName": "PreToolUse",
    "permissionDecision": "deny",
    "permissionDecisionReason": f"claude-harness: denied destructive command: {sys.argv[1]}",
  }
}))
PY
      fi
      _chx_append_activity "deny_destructive" "{\"tool\":\"$TOOL\"}"
      exit 0
    fi
    ;;
esac

# Log benign tool usage lightly.
_chx_append_activity "pre_tool_use" "{\"tool\":\"$TOOL\"}"
exit 0
