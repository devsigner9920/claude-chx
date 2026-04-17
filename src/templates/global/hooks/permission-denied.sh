#!/usr/bin/env bash
# Notification hook — we piggyback on Notification events to capture anything
# that looks like a permission denial or user-visible pause. There is no
# dedicated PermissionDenied hook in Claude Code, so we pattern-match the
# notification text instead.
set -euo pipefail
HERE="$(cd "$(dirname "$0")" && pwd)"
# shellcheck source=/dev/null
. "$HERE/_lib.sh"

EVENT="$(_chx_read_stdin)"
[ -z "$EVENT" ] && exit 0

msg=""
if _chx_has_jq; then
  msg="$(printf '%s' "$EVENT" | jq -r '.message // .notification.message // empty')"
elif _chx_has_python; then
  msg="$(printf '%s' "$EVENT" | python3 -c 'import json,sys; d=json.load(sys.stdin); print(d.get("message") or (d.get("notification") or {}).get("message") or "")')"
fi

[ -z "$msg" ] && exit 0

case "$msg" in
  *"permission"*|*"denied"*|*"blocked"*|*"rejected"*)
    safe="$(printf '%s' "$msg" | tr '\n' ' ' | sed 's/"/\\"/g' | head -c 400)"
    _chx_append_activity "permission_denied" "{\"message\":\"$safe\"}"
    ;;
  *)
    ;;
esac
exit 0
