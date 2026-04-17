---
description: Print the current claude-harness task graph as a tree
---

Read `.claude-harness/state/task-graph.json`, starting at `root_task_id`. Render the tree in text, one line per node:

```
● task_abc [running] researcher — "Gather API docs"
  ● task_def [complete] implementer — "Write fetch wrapper"
  ○ task_ghi [pending]   verifier   — "Run smoke"
```

Use `●` for running / complete, `○` for pending, `✗` for failed, `⏸` for paused. Do not fabricate nodes that are not in the JSON file.
