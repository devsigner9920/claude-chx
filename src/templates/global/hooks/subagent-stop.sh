#!/usr/bin/env bash
# SubagentStop — persist transcript tail and drop the agent from active set.
set -euo pipefail
HERE="$(cd "$(dirname "$0")" && pwd)"
# shellcheck source=/dev/null
. "$HERE/_lib.sh"

EVENT="$(_chx_read_stdin)"
[ -z "$EVENT" ] && exit 0

STATE="$(_chx_state_dir)"
[ -z "$STATE" ] && exit 0
mkdir -p "$STATE"

_chx_append_activity "subagent_stop" "{}"

if _chx_has_python; then
  python3 - "$EVENT" "$STATE/status.json" "$STATE/agent-runs" <<'PY'
import fcntl, json, os, sys, tempfile, time
event = json.loads(sys.argv[1]) if sys.argv[1] else {}
status_path = sys.argv[2]
runs_dir = sys.argv[3]
state_dir = os.path.dirname(status_path)
lock_path = os.path.join(state_dir, ".status.lock")

os.makedirs(runs_dir, exist_ok=True)

transcript = event.get("transcript_path") or ""
session = event.get("session_id") or "session"
last_message = ""
if transcript and os.path.exists(transcript):
    try:
        with open(transcript, "rb") as f:
            f.seek(0, 2)
            size = f.tell()
            f.seek(max(0, size - 8192))
            tail = f.read().decode("utf-8", errors="ignore")
            last_message = tail[-2000:]
    except Exception:
        pass

summary_path = os.path.join(runs_dir, f"{session}.summary.txt")
with open(summary_path, "a", encoding="utf-8") as f:
    f.write("--- subagent stop " + time.strftime("%Y-%m-%dT%H:%M:%SZ", time.gmtime()) + " ---\n")
    if transcript:
        f.write(f"transcript: {transcript}\n")
    if last_message:
        f.write(last_message + "\n")

lf = open(lock_path, "a+")
try:
    fcntl.flock(lf.fileno(), fcntl.LOCK_EX)
    status = {"active_agents": []}
    if os.path.exists(status_path):
        try:
            with open(status_path, "r", encoding="utf-8") as f:
                status = json.load(f)
        except Exception:
            pass
    active = status.get("active_agents") or []
    if active:
        active.pop()
    status["active_agents"] = active
    now = time.strftime("%Y-%m-%dT%H:%M:%SZ", time.gmtime())
    status["last_event"] = {"type": "subagent_stop", "ts": now, "transcript": transcript}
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
