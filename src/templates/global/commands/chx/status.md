---
description: Quick claude-harness status snapshot (tasks, agents, budget)
---

Show a short status snapshot for this repo's claude-harness state.

## Steps

1. Run in Bash: `chx status --json`
2. Parse the JSON and print a compact Korean summary:
   - `session_id`, `profile`
   - `root_status` with counts (total / running / complete / failed / pending)
   - Active agents, if any
   - `last_event.type` and timestamp
   - Budget spent / cap (if set)
3. Keep it short — 5–10 lines. Do not dump the full graph; for that, suggest `/chx:graph` or `/chx:resume`.
