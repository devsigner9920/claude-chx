#!/usr/bin/env bash
# PostToolUse:TaskUpdate — mirror status transitions into task-graph.json.
set -euo pipefail
HERE="$(cd "$(dirname "$0")" && pwd)"
# shellcheck source=/dev/null
. "$HERE/_lib.sh"

EVENT="$(_chx_read_stdin)"
[ -z "$EVENT" ] && exit 0

STATE="$(_chx_state_dir)"
[ -z "$STATE" ] && exit 0
mkdir -p "$STATE"
GRAPH="$STATE/task-graph.json"

_chx_append_activity "task_updated" "{}"

if _chx_has_python; then
  python3 - "$EVENT" "$GRAPH" <<'PY'
import fcntl, json, os, sys, tempfile, time

event = json.loads(sys.argv[1]) if sys.argv[1] else {}
graph_path = sys.argv[2]
state_dir = os.path.dirname(graph_path)
lock_path = os.path.join(state_dir, ".graph.lock")

tool_input = event.get("tool_input") or {}
task_id = tool_input.get("taskId") or tool_input.get("task_id") or tool_input.get("id")
if not task_id:
    sys.exit(0)
if not os.path.exists(graph_path):
    sys.exit(0)

os.makedirs(state_dir, exist_ok=True)
lf = open(lock_path, "a+")
try:
    fcntl.flock(lf.fileno(), fcntl.LOCK_EX)
    try:
        with open(graph_path, "r", encoding="utf-8") as f:
            graph = json.load(f)
    except Exception:
        sys.exit(0)

    nodes = graph.setdefault("nodes", {})
    node = nodes.get(task_id)
    if not node:
        node = {
            "id": task_id,
            "parent_id": None,
            "children": [],
            "title": tool_input.get("subject") or "untitled",
            "agent": None,
            "status": "pending",
            "notes": [],
            "artifacts": [],
        }
        nodes[task_id] = node

    now = time.strftime("%Y-%m-%dT%H:%M:%SZ", time.gmtime())
    if tool_input.get("subject"):
        node["title"] = tool_input["subject"]
    status = tool_input.get("status")
    if status:
        prev = node.get("status")
        node["status"] = status
        if status in ("in_progress", "running") and not node.get("started_at"):
            node["started_at"] = now
        if status in ("completed", "complete") and not node.get("completed_at"):
            node["completed_at"] = now
        if prev != status:
            node.setdefault("notes", []).append(f"{now} status {prev} -> {status}")

    fd, tmp = tempfile.mkstemp(prefix=".graph.", dir=state_dir)
    with os.fdopen(fd, "w", encoding="utf-8") as f:
        json.dump(graph, f, indent=2)
    os.replace(tmp, graph_path)
finally:
    try:
        fcntl.flock(lf.fileno(), fcntl.LOCK_UN)
    except Exception:
        pass
    lf.close()
PY
fi

exit 0
