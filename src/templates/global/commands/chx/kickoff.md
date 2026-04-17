---
description: Start a claude-harness orchestrated task inside this interactive session (no background spawn)
argument-hint: <task description — success criteria / must-use / must-not welcome>
---

You are about to drive a claude-harness orchestration **from inside this interactive session**, not as a detached background process. This keeps the permission flow normal — the user can approve/deny tool calls as they come up.

## Steps

1. **Pick up the task description.**
   - If the user already provided one as `$ARGUMENTS`, use it verbatim.
   - Otherwise, ask once: "어떤 작업을 실행할까? (성공 기준/제약/금지 사항을 한 문단으로 같이 써줘)". Wait for their single message, then use that text as the task.

2. **Run the inline kickoff.** Invoke the Bash tool:

   ```bash
   chx kickoff --inline --yes "<task description>"
   ```

   - `--inline` means no background spawn — only the expert brief + root task are generated.
   - `--yes` skips the CLI interview (stdin inside Claude Code is not a TTY anyway).
   - Stdout will include a hand-off payload the user doesn't need to read; you will consume it via the brief file.

3. **Read the generated brief.**
   - `Read .claude-harness/state/briefs/root.json`.
   - `Read .claude-harness/state/task-graph.json` to see the new root task id.

4. **You are now the orchestrator for this root task.** Follow the rules in `~/.claude/agents/orchestrator.md`:
   - Decompose via `TaskCreate` / `TaskUpdate` so the hook mirror keeps `task-graph.json` current.
   - **Dispatch subagents via `chx run-agent` (Bash tool), NOT the Task tool.** This enforces optimal model selection from the live registry. Example:
     ```bash
     chx run-agent implementer "Create src/index.ts with..." --complexity high --strategy quality --json
     ```
     The model (opus 4.7 vs sonnet 4.6 vs haiku 4.5) is auto-selected per registry benchmarks. Parse the JSON `output` field for the agent's response.
   - Never fabricate data. Never call `AskUserQuestion` inside a subagent (you're in the top-level session, so prompting the user is fine here).
   - Before declaring success, dispatch `verifier` with the brief's `success_criteria` and only accept pass/fail from actual command execution.
   - On completion: `TaskUpdate` the root task to `completed`, Read `.claude-harness/state/session-summary.md` first, then `Write` a short recap, then stop.
   - On hard blocker: `TaskUpdate` the relevant node to `paused` with a clear reason, write the reason to `session-summary.md`, and stop.

5. **Self-monitor every few steps.** After a subagent returns, after a meaningful file write, or roughly every 3–5 tool calls, run one of:

   ```bash
   chx status --json    # compact
   chx resume --json    # full tree + pending list
   ```

   Compare with your memory of the last snapshot and give the user a one-liner ("2/4 pending → 3/4 complete"). Do not spam if nothing changed.

6. **Phase continuation (CRITICAL).** After verifier returns ALL PASS for the current phase:
   - Re-read the ORIGINAL task description.
   - If the task mentions Phase 2, Phase 3, etc. that haven't been done yet: **DO NOT TERMINATE.**
   - Write an interim summary ("Phase N 완료, Phase N+1 시작"), generate new subtasks, continue the loop.
   - Only proceed to termination when EVERY phase/stage in the original task is implemented and verified.
   - Report to user: "Phase N 완료 (X criteria pass). Phase N+1 시작합니다."

7. **Termination contract (only after ALL phases done).**
   - Final check: list all phases mentioned in the original task. Confirm each is done.
   - `TaskUpdate` root to `completed` → `Read` then `Write` `session-summary.md` with full recap → verify `task-graph.json` → Korean summary → stop.
   - On hard blocker: `TaskUpdate` to `paused`, write reason, reply with blocker, stop.

8. **Keep the user informed** — short progress updates between tool calls. No silent long stretches.

## Notes

- All hooks (`SessionStart`, `PreToolUse` deny, `PostToolUse:TaskCreate`, `SubagentStop`, `Stop`) fire automatically in this session because they are wired at user scope. You don't need to do anything to enable them.
- If the user wants a detached background orchestrator instead, they should run `chx kickoff "<task>"` from a terminal outside of Claude Code — **not** from this slash command.
