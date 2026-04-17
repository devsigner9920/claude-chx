---
description: Self-check loop — read current state, summarize, stop (for the orchestrator to call between steps)
---

This command is meant to be invoked by the active orchestrator session every few steps, not as a long-running watcher. It gives you (the model) a cheap way to stay aware of state changes that other sessions / hooks have made.

Steps:

1. Run `chx resume --json` via Bash.
2. Parse and compare with your memory of the previous snapshot:
   - New completed nodes → acknowledge "✓ 방금 X 완료됨" to the user.
   - New failed / paused nodes → surface the blocker immediately and decide whether to retry or escalate.
   - Budget usage → if close to the cap, warn the user.
3. Do not take any action based on this check alone — its purpose is observation + user notification. Resume your orchestrator flow afterwards.
4. If nothing changed, return silently (do not spam the user with "no changes").
