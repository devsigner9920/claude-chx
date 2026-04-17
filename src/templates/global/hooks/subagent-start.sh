#!/usr/bin/env bash
# PreToolUse:Task — fires when the orchestrator is about to spawn a subagent.
set -euo pipefail
HERE="$(cd "$(dirname "$0")" && pwd)"
# shellcheck source=/dev/null
. "$HERE/_lib.sh"

EVENT="$(_chx_read_stdin)"
[ -z "$EVENT" ] && exit 0

STATE="$(_chx_state_dir)"
[ -z "$STATE" ] && exit 0
mkdir -p "$STATE"

_chx_append_activity "subagent_start" "{}"

if _chx_has_python; then
  python3 - "$EVENT" "$STATE/status.json" <<'PY'
import fcntl, json, os, sys, tempfile, time
event = json.loads(sys.argv[1]) if sys.argv[1] else {}
status_path = sys.argv[2]
state_dir = os.path.dirname(status_path)
lock_path = os.path.join(state_dir, ".status.lock")

ti = event.get("tool_input") or {}
agent = ti.get("subagent_type") or ti.get("agent") or ti.get("agentType") or "unknown"
desc = ti.get("description") or ""

os.makedirs(state_dir, exist_ok=True)
lf = open(lock_path, "a+")
try:
    fcntl.flock(lf.fileno(), fcntl.LOCK_EX)
    status = {"active_agents": [], "total": 0, "running": 0, "complete": 0, "failed": 0, "paused": 0}
    if os.path.exists(status_path):
        try:
            with open(status_path, "r", encoding="utf-8") as f:
                status = json.load(f)
        except Exception:
            pass

    active = status.get("active_agents") or []
    now = time.strftime("%Y-%m-%dT%H:%M:%SZ", time.gmtime())
    entry = {"agent": agent, "description": desc, "started_at": now}
    active.append(entry)
    status["active_agents"] = active
    status["last_event"] = {"type": "subagent_start", "agent": agent, "ts": now}
    status["updated_at"] = now

    fd, tmp = tempfile.mkstemp(prefix=".status.", dir=state_dir)
    with os.fdopen(fd, "w", encoding="utf-8") as f:
        json.dump(status, f, indent=2)
    os.replace(tmp, status_path)
finally:
    try:
        fcntl.flock(lf.fileno(), fcntl.LOCK_UN)
    except Exception:
        pass
    lf.close()
PY
fi
exit 0
