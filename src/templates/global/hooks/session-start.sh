#!/usr/bin/env bash
# SessionStart hook — injects a concise session summary back into the model
# context so /clear-style resets pick up where we left off.
set -euo pipefail
HERE="$(cd "$(dirname "$0")" && pwd)"
# shellcheck source=/dev/null
. "$HERE/_lib.sh"

STATE="$(_chx_state_dir)"
if [ -z "$STATE" ] || [ ! -f "$STATE/session-summary.md" ]; then
  exit 0
fi

summary="$(head -c 3000 "$STATE/session-summary.md" 2>/dev/null || true)"
if [ -z "$summary" ]; then
  exit 0
fi

_chx_append_activity "session_start" "{}"

if _chx_has_jq; then
  jq -n --arg s "$summary" '{
    hookSpecificOutput: {
      hookEventName: "SessionStart",
      additionalContext: ($s | tostring)
    }
  }'
elif _chx_has_python; then
  python3 - "$summary" <<'PY'
import json, sys
summary = sys.argv[1]
print(json.dumps({
  "hookSpecificOutput": {
    "hookEventName": "SessionStart",
    "additionalContext": summary,
  }
}))
PY
fi
