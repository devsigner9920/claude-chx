# AGENTS.md — claude-harness companion

This file is read by Codex-compatible runtimes (including GPT-5.4 Codex). It mirrors the claude-harness subagent contract so the same repo can be driven by either runtime, with Claude Code as the primary enforcement layer.

## Project contract
- Runtime state lives in `./.claude-harness/state/`. Read `briefs/root.json` first, then `task-graph.json`.
- `.claude/` is protected and contains only static config. Do not write runtime logs into `.claude/`.
- Never fabricate live data, APIs, or benchmarks. If you don't have real evidence, delegate to `researcher` or `web-crawler`.

## Delegation rules
Codex subagents must be requested **explicitly**. The orchestrator should delegate whenever a step is non-trivial:

- **researcher** — doc/library lookups, prefer context7 MCP, fall back to web.
- **web-crawler** — bounded-complete crawling of a named source.
- **implementer** — real code/config changes, with a self-check before replying.
- **verifier** — run the brief's `success_criteria` as actual commands, report pass/fail with stdout.
- **next-task-architect** — derive the next subtask when unsure.

The orchestrator handles graph upkeep, verification gates, and termination. Do not stop until every success criterion has passed real verification or a blocker is documented.

## Observability
- Append to `.claude-harness/state/activity.jsonl` whenever a non-trivial step starts or finishes.
- Write subagent outputs as JSON under `.claude-harness/state/artifacts/<task_id>/`.

## Forbidden
- `AskUserQuestion` or any equivalent inside a subagent.
- Editing `.claude/` during runtime.
- Placing TODOs or stubs in committed code.
