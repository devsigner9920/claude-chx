#!/usr/bin/env bash
# PostToolUse:TaskCreate — mirror TaskCreate into task-graph.json.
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

_chx_append_activity "task_created" "{}"

if _chx_has_python; then
  python3 - "$EVENT" "$GRAPH" <<'PY'
import fcntl, json, os, sys, tempfile, time

event = json.loads(sys.argv[1]) if sys.argv[1] else {}
graph_path = sys.argv[2]
state_dir = os.path.dirname(graph_path)
lock_path = os.path.join(state_dir, ".graph.lock")

tool_input = event.get("tool_input") or {}
tool_response = event.get("tool_response") or {}

task_id = (
    tool_response.get("task_id")
    or tool_response.get("id")
    or tool_input.get("id")
    or f"task_{int(time.time()*1000)}"
)
subject = tool_input.get("subject") or tool_input.get("description") or "untitled"
description = tool_input.get("description") or ""

os.makedirs(state_dir, exist_ok=True)
lf = open(lock_path, "a+")
try:
    fcntl.flock(lf.fileno(), fcntl.LOCK_EX)
    graph = {"version": 1, "nodes": {}, "status": "running"}
    if os.path.exists(graph_path):
        try:
            with open(graph_path, "r", encoding="utf-8") as f:
                graph = json.load(f)
        except Exception:
            pass

    nodes = graph.setdefault("nodes", {})
    now = time.strftime("%Y-%m-%dT%H:%M:%SZ", time.gmtime())
    node = nodes.get(task_id) or {
        "id": task_id,
        "parent_id": None,
        "children": [],
        "title": subject,
        "expert_prompt_path": None,
        "agent": None,
        "status": "pending",
        "created_at": now,
        "started_at": None,
        "completed_at": None,
        "artifacts": [],
        "notes": [],
        "assumptions": [],
        "verification": None,
    }
    notes = node.get("notes") or []
    if description and description not in notes:
        notes = notes + [description]
    node.update({"title": subject or node.get("title"), "notes": notes})
    nodes[task_id] = node
    if not graph.get("root_task_id"):
        graph["root_task_id"] = task_id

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
