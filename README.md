# claude-harness (`chx`)

Repo-installable orchestration harness built on top of Claude Code.

Flow: **kickoff → expert brief → orchestration → implementation → verification → monitoring**, with subagent-driven execution, hook-mirrored state, and an Ink TUI. All global assets (agents, hooks, slash commands) live under `~/.claude/`, while runtime state (task graph, activity, artifacts) lives under `<repo>/.claude-harness/state/`.

## Requirements

- Node.js 20+
- Claude Code CLI (`claude`, v2.1+) on `PATH`, authenticated
- macOS or Linux (bash hooks use python3 for atomic graph updates — python3 is required)
- Optional: `uv` / `uvx` for the fetch MCP; `npx` for context7 and playwright MCPs (both usually come with Node)

---

## Install (choose one)

### A. From the dev checkout — `npm link` (fastest for iteration)

Use this when you're iterating on the harness itself. Any edit in the checkout is immediately live.

```bash
git clone <your-fork-or-local-path> ~/claude-harness
cd ~/claude-harness
npm install
npm link                 # exposes `chx` and `claude-harness` globally
chx --version            # 0.2.0
```

### B. From a packed tarball — zero-dependency distribution

`npm pack` produces a single `.tgz` that can be installed on any machine.

```bash
# on the dev machine
cd ~/claude-harness
npm pack                 # → claude-harness-0.2.0.tgz (≈ 36 KB)

# ship the tarball (scp / usb / slack / etc), then on the target:
npm install -g ./claude-harness-0.2.0.tgz
chx --version
```

### C. From GitHub — no registry needed

Once pushed to a repo, any machine can install directly:

```bash
npm install -g github:<owner>/claude-harness
# or pin a tag / commit:
npm install -g github:<owner>/claude-harness#v0.2.0
npm install -g https://github.com/<owner>/claude-harness#main
```

### D. From npm (after `npm publish`)

Not published yet. Once the maintainer runs `npm publish --access public`, any machine can do:

```bash
npm install -g claude-harness
```

---

## One-time machine setup

After installing the package (any of A–D above), wire the global assets and register MCP servers **once per machine**:

```bash
chx install-global       # copies agents/hooks/commands into ~/.claude/ and patches ~/.claude/settings.json
chx install-mcp          # registers core + optional MCP servers via `claude mcp add`
```

`install-global` does the following under `~/.claude/`:

- `agents/` — 7 agents: `orchestrator`, `brief-architect`, `next-task-architect`, `researcher`, `web-crawler`, `implementer`, `verifier`
- `hooks/claude-harness/` — 9 hook scripts (SessionStart, PreToolUse deny, PostToolUse:TaskCreate/TaskUpdate, SubagentStop, Stop, Notification, shared `_lib.sh`)
- `commands/chx/` — 6 slash commands: `/chx:kickoff`, `/chx:resume`, `/chx:status`, `/chx:graph`, `/chx:monitor`, `/chx:watch`
- `settings.json` — patch-merged hook registrations (existing hooks and plugins are preserved; the previous file is backed up as `settings.json.bak`)

`install-mcp` installs:

- **core**: `context7`, `fetch`, `playwright` — always installed
- **optional-auth**: `brave-search`, `tavily` — installed only if `BRAVE_API_KEY` / `TAVILY_API_KEY` are present in the shell env or `~/.claude-harness/secrets.env` (chmod 600)

Use `--non-interactive` to skip prompts when secrets aren't present.

---

## Per-repo setup

Run once inside each repo you want to orchestrate:

```bash
cd my-repo
chx init                 # creates .claude/ + .claude-harness/state/ and adds .claude-harness/state/ to .gitignore
chx doctor               # sanity check (node / claude CLI / global assets / MCP / repo scaffold)
```

---

## Running a task

### Inside an interactive Claude session (recommended for normal use)

```
/chx:kickoff 마케팅 이벤트 랜딩페이지 만들어. 성공기준: Next.js 15 앱라우터, vitest 1케이스 통과. 제약: tailwind 재사용.
```

What happens:

1. Claude reads your `$ARGUMENTS` as the task text.
2. Claude shells out to `chx kickoff --inline --yes "<task>"`, which runs the `brief-architect` agent to produce an expert brief JSON and registers a root task in the graph **without** spawning a detached orchestrator.
3. Your current session takes the `orchestrator` role and drives the task: `TaskCreate`/`TaskUpdate`, subagent dispatch via the `Task` tool (`researcher`, `implementer`, `verifier`, `web-crawler`, `next-task-architect`), verification gate, termination.
4. Every 3–5 tool calls Claude runs `chx status --json` to self-monitor and give you a one-line progress update.
5. Normal Claude Code permission prompts still work — you approve or deny each sensitive tool call.

### Detached background (CI, long-running, or "fire-and-forget")

From a **regular terminal outside** Claude Code:

```bash
chx kickoff "<task>"                 # interviews you (3 questions), then spawns a detached `claude -p --agent orchestrator`
chx monitor                          # live Ink TUI
```

Flags:

- `--profile frontier|balanced|reviewed` — permission mode. Auto-detects: `frontier` (bypass) when a container/devcontainer/CI signal is present, else `balanced` (auto).
- `--no-tui` — skip auto-opening the TUI.
- `--inline` — generate brief + root task only, no spawn (used by `/chx:kickoff`).
- `--dry-run` — print the underlying `claude` invocation without running it.
- `--budget <usd>` — optional soft cap.
- `--yes` — skip the interview even if stdin is a TTY.

---

## Resuming an interrupted run

```
/chx:resume                          # inside Claude: reads graph, shows pending tree, picks up in-session
/chx:resume background               # inside Claude: respawns a detached orchestrator instead
```

or from a terminal:

```bash
chx resume                           # prints task tree + pending list + live orchestrator detection
chx resume --spawn                   # respawn a detached orchestrator to pick up pending nodes
chx resume --json                    # machine-readable
```

`chx resume` also detects whether a previous detached orchestrator is still alive by PID so you don't accidentally spawn two.

---

## Observability

```bash
chx status                           # compact summary
chx status --json                    # machine-readable
chx monitor                          # live Ink TUI (graph + agents + activity + budget)
```

Or from inside Claude:

```
/chx:status
/chx:graph
/chx:watch                           # self-check between orchestration steps
```

Runtime state layout:

```
<repo>/.claude-harness/state/
  task-graph.json                    # authoritative DAG, hook-mirrored from TaskCreate/TaskUpdate
  activity.jsonl                     # append-only event log
  status.json                        # active agents + last event
  session-summary.md                 # human-readable recap (updated on completion / pause)
  briefs/root.json                   # expert brief from brief-architect
  artifacts/<task_id>/               # verifier reports, research notes, crawl dumps, generated data
  agent-runs/root/<session>.jsonl    # raw `claude -p` stream-json logs
```

`.claude/` is treated as protected — only static config (`settings.json`, `CLAUDE.md`, optional repo agents) goes there. All runtime state is isolated to `.claude-harness/`.

---

## CLI reference

| Command | Purpose |
|---|---|
| `chx init [path]` | Scaffold `.claude/` and `.claude-harness/state/` in a repo |
| `chx install-global` | Install agents, hooks, commands to `~/.claude/` (patch-merge) |
| `chx install-mcp [--non-interactive] [--scope user\|project\|local]` | Register core + optional MCP servers via `claude mcp add` |
| `chx kickoff <task> [--profile …] [--inline] [--no-tui] [--yes] [--dry-run] [--budget <usd>]` | Interview → brief → (inline or background) orchestrator |
| `chx resume [--json] [--spawn] [--profile …]` | Task tree + pending list, with optional respawn |
| `chx monitor` | Live Ink TUI |
| `chx status [--json]` | One-shot snapshot |
| `chx doctor` | Environment + scaffold sanity check |
| `chx export-codex` | Emit `AGENTS.md` + `.codex/` companion files |

## Slash command reference (inside Claude Code)

| Command | What it does |
|---|---|
| `/chx:kickoff <task>` | Generate brief inline + take orchestrator role in-session |
| `/chx:resume [background\|interactive]` | Read current graph + continue or respawn |
| `/chx:status` | Compact status snapshot |
| `/chx:graph` | Print the task tree |
| `/chx:monitor` | Inline snapshot + reminder about the external Ink TUI |
| `/chx:watch` | Self-check (observation-only) between orchestration steps |

## Agent roster

- **`orchestrator`** — decomposes the task graph, spawns subagents, enforces the verification gate, terminates only when all success criteria pass verification or a blocker is documented.
- **`brief-architect`** — converts the raw task + kickoff answers into an expert brief JSON (title, expert prompt, success criteria, constraints, assumptions). Never asks the user.
- **`next-task-architect`** — derives the next concrete subtask from the current graph and artifacts.
- **`researcher`** — real-evidence gathering. Prefers context7 MCP, falls back to web, delegates to `web-crawler` for bounded-complete crawls.
- **`web-crawler`** — bounded-complete crawling with robots/rate-limit/pagination respect.
- **`implementer`** — real code/config changes with a self-check (no TODOs, no stubs).
- **`verifier`** — maps each success criterion to a real executable check and returns cold pass/fail with exact stdout and exit codes.

## Non-negotiables (baked into every agent prompt)

- Never fabricate live data, APIs, benchmarks, or verification results.
- Never call `AskUserQuestion` from inside a subagent (the CLI/slash command handles the interview).
- Never write runtime state to `.claude/`.
- Never self-declare success — verification goes through the `verifier` subagent running real commands.
- When blocked, document the blocker and stop. Do not hang silently.

---

## Troubleshooting

Run `chx doctor` first. It checks node version, the `claude` CLI, global asset presence, MCP registration, repo scaffold, and the default permission profile.

- **"claude CLI not found"** — install Claude Code and ensure `claude` is on `PATH`.
- **"MCP core not registered"** — run `chx install-mcp`. For optional-auth servers, export `BRAVE_API_KEY` / `TAVILY_API_KEY` first or let the interactive installer prompt you.
- **Hooks not firing** — confirm `~/.claude/settings.json` has a `hooks` block pointing at `~/.claude/hooks/claude-harness/*.sh`, and that those files are executable. `chx install-global` sets `chmod +x` automatically.
- **`/chx:kickoff` shows up as `/kickoff`** — older install left legacy top-level command files. Re-run `chx install-global`; it backs them up as `.bak` and removes the legacy entries.
- **Orchestrator hangs in background mode** — check `<repo>/.claude-harness/state/agent-runs/root/<session>.stderr.log` and `activity.jsonl`. `chx resume` detects the live PID and lets you respawn or take over in-session.

## Uninstall

```bash
npm uninstall -g claude-harness              # or: npm unlink -g claude-harness
# optional cleanup:
rm -rf ~/.claude/agents/{orchestrator,brief-architect,next-task-architect,researcher,web-crawler,implementer,verifier}.md
rm -rf ~/.claude/hooks/claude-harness
rm -rf ~/.claude/commands/chx
# restore the pre-harness settings if you kept the backup:
mv ~/.claude/settings.json.bak ~/.claude/settings.json
```

Per-repo cleanup is just `rm -rf <repo>/.claude-harness`. `.claude/` in the repo stays untouched.
