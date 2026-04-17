#!/usr/bin/env bash
# Stop — fires at the end of a top-level Claude session (e.g. the orchestrator
# finishing). We tail the transcript for the last `result` event and finalize
# the root task status + session-summary.md accordingly.
set -euo pipefail
HERE="$(cd "$(dirname "$0")" && pwd)"
# shellcheck source=/dev/null
. "$HERE/_lib.sh"

EVENT="$(_chx_read_stdin)"
[ -z "$EVENT" ] && exit 0

STATE="$(_chx_state_dir)"
[ -z "$STATE" ] && exit 0

_chx_append_activity "stop" "{}"

if _chx_has_python; then
  python3 - "$EVENT" "$STATE/task-graph.json" "$STATE/session-summary.md" <<'PY'
import fcntl, json, os, sys, tempfile, time

event = json.loads(sys.argv[1]) if sys.argv[1] else {}
graph_path = sys.argv[2]
summary_path = sys.argv[3]
state_dir = os.path.dirname(graph_path)
lock_path = os.path.join(state_dir, ".graph.lock")

transcript = event.get("transcript_path") or ""
result = None
if transcript and os.path.exists(transcript):
    try:
        with open(transcript, "rb") as f:
            f.seek(0, 2)
            size = f.tell()
            f.seek(max(0, size - 32768))
            tail = f.read().decode("utf-8", errors="ignore")
        for line in reversed(tail.splitlines()):
            if not line.strip():
                continue
            try:
                obj = json.loads(line)
            except Exception:
                continue
            if obj.get("type") == "result":
                result = obj
                break
    except Exception:
        pass

if not os.path.exists(graph_path):
    sys.exit(0)

lf = open(lock_path, "a+")
try:
    fcntl.flock(lf.fileno(), fcntl.LOCK_EX)
    try:
        with open(graph_path, "r", encoding="utf-8") as f:
            graph = json.load(f)
    except Exception:
        sys.exit(0)

    root_id = graph.get("root_task_id")
    if not root_id or root_id not in graph.get("nodes", {}):
        sys.exit(0)
    root = graph["nodes"][root_id]
    if root.get("status") in ("complete", "completed", "failed"):
        sys.exit(0)

    # Only finalize if this Stop event almost certainly corresponds to the
    # orchestrator session (not a random nested claude invocation). Heuristic:
    # the transcript must be a claude -p session (we cannot cleanly tag it),
    # and we only upgrade status when a result event is present.
    if not result:
        sys.exit(0)

    is_error = bool(result.get("is_error"))
    terminal_reason = result.get("terminal_reason") or ""
    result_text = (result.get("result") or "").lower()

    # Check for a verifier artifact saying PASS.
    artifacts_dir = os.path.join(state_dir, "artifacts")
    pass_found = False
    fail_found = False
    if os.path.isdir(artifacts_dir):
        for dirpath, _, files in os.walk(artifacts_dir):
            for name in files:
                if name not in ("verification.md", "verification.json", "verification.txt"):
                    continue
                try:
                    with open(os.path.join(dirpath, name), "r", encoding="utf-8") as f:
                        content = f.read().lower()
                except Exception:
                    continue
                if "overall: pass" in content or '"overall": "pass"' in content:
                    pass_found = True
                if "overall: fail" in content or '"overall": "fail"' in content:
                    fail_found = True

    now = time.strftime("%Y-%m-%dT%H:%M:%SZ", time.gmtime())
    if not is_error and (pass_found or "pass" in result_text) and not fail_found:
        root["status"] = "complete"
        root["completed_at"] = now
        root.setdefault("notes", []).append(f"{now} finalized by Stop hook (verifier PASS)")
    elif is_error or fail_found:
        root["status"] = "failed"
        root["completed_at"] = now
        root.setdefault("notes", []).append(f"{now} finalized by Stop hook (failure)")
    else:
        root["status"] = "paused"
        root.setdefault("notes", []).append(f"{now} finalized by Stop hook (unknown — verifier artifact missing)")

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

if os.path.exists(summary_path) and "_No activity yet_" in open(summary_path).read():
    with open(summary_path, "a", encoding="utf-8") as f:
        f.write(f"\n## finalized {time.strftime('%Y-%m-%dT%H:%M:%SZ', time.gmtime())}\nroot: {root.get('status')}\n")
PY
fi

exit 0
