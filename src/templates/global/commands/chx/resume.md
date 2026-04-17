---
description: Resume a previously-kicked-off claude-harness task inside this session
---

You are resuming a claude-harness orchestration. A prior `chx kickoff` run may have been interrupted (session closed, background orchestrator killed, etc.).

## Steps

1. **Get the current state summary.** Run via the Bash tool:

   ```bash
   chx resume --json
   ```

   Parse the JSON. Key fields:
   - `session_id`, `root_task_id`, `summary` (total / running / complete / failed / pending)
   - `pending[]` — list of pending/running nodes
   - `brief.title`, `brief.success_criteria[]`
   - `live_orchestrator` — non-null if a background orchestrator is still alive

2. **Show the user a short readable summary.** Use a table or bullet list with:
   - Title (from brief)
   - Root status + counts
   - List of pending/running tasks with status and title
   - Whether a background orchestrator is already running (if yes, suggest `chx monitor` and stop — do NOT start a second one)

3. **Ask the user**: "이어서 진행할까? (interactive | background | cancel)"

   - **interactive** (default): you pick up the orchestrator role in this session. Read `briefs/root.json` and `task-graph.json`, then continue per the rules in `~/.claude/agents/orchestrator.md`. Treat any "running" node that has no live agent as effectively "pending" — TaskUpdate it back to `pending` before re-dispatching.
   - **background**: run `chx resume --spawn` to respawn a detached orchestrator and then `chx monitor` to watch. Do not do the work yourself.
   - **cancel**: stop.

4. **When resuming interactively**, remember:
   - Do not re-run work that `verifier` already marked PASS (check `.claude-harness/state/artifacts/*/verification.*`).
   - Do not fabricate progress. Only use real tool calls and honest pass/fail from `verifier`.
   - Honor the brief's `success_criteria` as the contract.
   - Terminate by `TaskUpdate`-ing the root to `completed` and appending a recap to `session-summary.md`.

## Notes

- Global hooks stay active, so every `TaskCreate` / `TaskUpdate` / `Task` / subagent-stop you make will mirror into `.claude-harness/state/` automatically.
- If the JSON from step 1 reports `"root_task_id": null` or the summary shows `total=0`, there is nothing to resume — tell the user and suggest `/kickoff` instead.
