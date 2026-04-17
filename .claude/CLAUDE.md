# Repository notes for claude-harness

This repository is managed by [`claude-harness`](https://github.com/) (`chx`).

## State
- Runtime state lives in `./.claude-harness/state/`:
  - `task-graph.json` — authoritative task DAG.
  - `activity.jsonl` — hook-mirrored event stream.
  - `briefs/` — expert briefs produced by `brief-architect`.
  - `artifacts/` — subagent outputs (research notes, crawl dumps, verification reports).
  - `agent-runs/` — raw `claude -p` logs per root run.
- `.claude/` is protected and contains only static config (`settings.json`, `CLAUDE.md`, optional repo agents). Do not write runtime logs here.

## Conventions
- Prefer real implementations over stubs or TODOs.
- Do not fabricate live data, API responses, or benchmarks. Delegate to `researcher` or `web-crawler` when real info is missing.
- Update the task graph via `TaskCreate` / `TaskUpdate` — the global hooks mirror those calls into `task-graph.json`.
- Verification goes through the `verifier` subagent, which runs actual commands and records exit codes.

## Running
- `chx kickoff "task description"` — interviews you, synthesizes an expert brief, spawns the orchestrator.
- `chx monitor` — live TUI.
- `chx status` — one-shot summary.
- `chx doctor` — sanity check.
