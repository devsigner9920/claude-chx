# claude-harness (`chx`)

Repo-installable orchestration harness built on top of Claude Code.

Flow: **kickoff → complexity classification → expert brief → tiered execution → verification → monitoring**, with subagent-driven execution, hook-mirrored state, dynamic model routing, and an Ink TUI. All global assets (agents, hooks, slash commands) live under `~/.claude/`, while runtime state (task graph, activity, artifacts) lives under `<repo>/.claude-harness/state/`.

## Requirements

- Node.js 20+
- Claude Code CLI (`claude`, v2.1+) on `PATH`, authenticated
- macOS or Linux (bash hooks use python3 for atomic graph updates — python3 is required)
- Optional: `uv` / `uvx` for the fetch MCP; `npx` for context7 / playwright / xcodebuild / maestro MCPs (usually bundled with Node)
- Optional (mobile MCPs): Xcode + iOS Simulator (macOS only) for `xcodebuild-mcp`; a running Android emulator or iOS simulator for `maestro-mcp`

---

## Install (choose one)

### A. From the dev checkout — `npm link` (fastest for iteration)

Use this when you're iterating on the harness itself. Any edit in the checkout is immediately live.

```bash
git clone <your-fork-or-local-path> ~/claude-harness
cd ~/claude-harness
npm install
npm link                 # exposes `chx` and `claude-harness` globally
chx --version            # 0.3.0
```

### B. From a packed tarball — zero-dependency distribution

`npm pack` produces a single `.tgz` that can be installed on any machine.

```bash
# on the dev machine
cd ~/claude-harness
npm pack                 # → claude-harness-0.3.0.tgz

# ship the tarball (scp / usb / slack / etc), then on the target:
npm install -g ./claude-harness-0.3.0.tgz
chx --version
```

### C. From GitHub — no registry needed

Once pushed to a repo, any machine can install directly:

```bash
npm install -g github:devsigner9920/claude-chx
# or pin a tag / commit:
npm install -g github:devsigner9920/claude-chx#v0.3.0
npm install -g https://github.com/devsigner9920/claude-chx#main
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
chx install-mcp          # registers core + mobile + optional MCP servers via `claude mcp add`
chx model-sync --builtin # seed ~/.claude-harness/models/registry.json for dynamic model routing
```

`install-global` does the following under `~/.claude/`:

- `agents/` — 7 agents: `orchestrator`, `brief-architect`, `next-task-architect`, `researcher`, `web-crawler`, `implementer`, `verifier`
- `hooks/claude-harness/` — 9 hook scripts (SessionStart, PreToolUse deny, PostToolUse:TaskCreate/TaskUpdate, SubagentStop, Stop, Notification, shared `_lib.sh`)
- `commands/chx/` — 6 slash commands: `/chx:kickoff`, `/chx:resume`, `/chx:status`, `/chx:graph`, `/chx:monitor`, `/chx:watch`
- `settings.json` — patch-merged hook registrations (existing hooks and plugins are preserved; the previous file is backed up as `settings.json.bak`)

`install-mcp` installs three groups in order:

- **core** (always): `context7`, `fetch`, `playwright`
- **mobile** (platform-gated): `xcodebuild-mcp` (macOS only — Xcode/simulator/watchOS), `maestro-mcp` (cross-platform Android/iOS UI E2E). Non-matching platforms are auto-skipped.
- **optional-auth** (env-gated): `brave-search`, `tavily` — installed only when `BRAVE_API_KEY` / `TAVILY_API_KEY` is present in the shell env or `~/.claude-harness/secrets.env` (chmod 600). The interactive installer will prompt for missing keys.

Use `--non-interactive` to skip prompts when secrets aren't present. Use `--scope user|project|local` to control where MCPs are registered.

`model-sync` writes a model registry to `~/.claude-harness/models/registry.json` that the dynamic router consults when picking a model per agent / complexity / strategy. The bundled `--builtin` snapshot is included with the package; omit the flag to attempt a live fetch.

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
2. Claude shells out to `chx kickoff --inline --yes "<task>"`, which:
   - **Classifies** the task into `LIGHT` / `MEDIUM` / `FULL` (see "Execution tiers" below).
   - For `MEDIUM` / `FULL`, runs `brief-architect` to produce an expert brief JSON and registers a root task in the graph **without** spawning a detached orchestrator.
   - For `LIGHT`, skips orchestration entirely and runs vanilla `claude -p` (in-session this branch is a no-op since you're already in Claude).
3. Your current session takes the `orchestrator` role and drives the task: `TaskCreate`/`TaskUpdate`, subagent dispatch via the `Task` tool or `chx run-agent` (`researcher`, `implementer`, `verifier`, `web-crawler`, `next-task-architect`), verification gate, termination.
4. Every 3–5 tool calls Claude runs `chx status --json` to self-monitor and give you a one-line progress update.
5. Normal Claude Code permission prompts still work — you approve or deny each sensitive tool call.

### Detached background (CI, long-running, or "fire-and-forget")

From a **regular terminal outside** Claude Code:

```bash
chx kickoff "<task>"                 # classifies, interviews you (3 questions), then either runs vanilla claude -p (LIGHT) or spawns a detached orchestrator (MEDIUM/FULL)
chx monitor                          # live Ink TUI
```

Flags:

- `--profile frontier|balanced|reviewed` — permission mode. Auto-detects: `frontier` (bypass) when a container/devcontainer/CI signal is present, else `balanced` (auto).
- `--tier LIGHT|MEDIUM|FULL` — override the auto-classifier.
- `--no-tui` — skip auto-opening the TUI.
- `--inline` — generate brief + root task only, no spawn (used by `/chx:kickoff`).
- `--dry-run` — print the underlying `claude` invocation without running it.
- `--budget <usd>` — optional soft cap.
- `--yes` — skip the interview even if stdin is a TTY.

---

## Execution tiers

`chx kickoff` runs every task through `taskClassifier`, which scores complexity signals (scope verbs, file count, multi-step language, success criteria, etc.) and returns one of three tiers. The orchestrator prompt branches on this:

| Tier | Score | Behavior |
|---|---|---|
| **LIGHT** | < 12 | Skips orchestration. Runs `claude -p "<task>"` directly with the resolved permission mode. No brief, no task graph, no subagents. |
| **MEDIUM** | 12–34 | Brief + root task + single-session orchestrator. Implements, tests, and verifies in one pass *without* dispatching subagents. Max 2 fix cycles before reporting a blocker. |
| **FULL** | ≥ 35 | Full pipeline: brief, decomposition, subagent dispatch via `chx run-agent`, mandatory `verifier` gate, no self-declared success. |

Override with `--tier LIGHT|MEDIUM|FULL` when the classifier guesses wrong.

---

## Dynamic model routing

`chx run-agent <agent> "<prompt>"` selects a model per call from `~/.claude-harness/models/registry.json` based on:

- `--complexity low|high` — passed through to `selectModel`.
- `--strategy quality|balanced|budget` — bias toward capability, balance, or cost.
- `--providers <list>` — comma-separated; defaults to `anthropic`. (v0.3 routes anthropic only; the registry schema is provider-agnostic.)
- `--model <id>` — hard override.
- `--dry-run` — print the selection + reason without invoking `claude`.

The orchestrator uses this to delegate subagents at routed models instead of pinning a single global model. Run `chx model-sync` periodically to refresh the registry; `chx model-sync --builtin` writes the snapshot bundled with the package.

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

Global model registry: `~/.claude-harness/models/registry.json` (written by `chx model-sync`).
Optional secrets: `~/.claude-harness/secrets.env` (chmod 600).

---

## CLI reference

| Command | Purpose |
|---|---|
| `chx init [path]` | Scaffold `.claude/` and `.claude-harness/state/` in a repo |
| `chx install-global` | Install agents, hooks, commands to `~/.claude/` (patch-merge) |
| `chx install-mcp [--non-interactive] [--scope user\|project\|local]` | Register core + mobile + optional MCP servers via `claude mcp add` |
| `chx kickoff <task> [--profile …] [--tier …] [--inline] [--no-tui] [--yes] [--dry-run] [--budget <usd>]` | Classify → interview → brief → (inline / vanilla / background) execution |
| `chx resume [--json] [--spawn] [--profile …]` | Task tree + pending list, with optional respawn |
| `chx monitor` | Live Ink TUI |
| `chx status [--json]` | One-shot snapshot |
| `chx doctor` | Environment + scaffold sanity check |
| `chx model-sync [--builtin]` | Refresh model registry (live fetch or bundled snapshot) |
| `chx run-agent <agent> "<prompt>" [--model …] [--complexity low\|high] [--strategy quality\|balanced\|budget] [--providers …] [--dry-run]` | Run a single agent with auto-routed model selection |
| `chx export-codex` | Emit `AGENTS.md` + `.codex/` companion files |

## Slash command reference (inside Claude Code)

| Command | What it does |
|---|---|
| `/chx:kickoff <task>` | Classify + generate brief inline + take orchestrator role in-session |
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

## MCP roster

- **core**: `context7` (live library docs), `fetch` (HTTP fetcher via uvx), `playwright` (browser automation)
- **mobile**: `xcodebuild-mcp` (Xcode build / iOS simulator / watchOS — macOS only), `maestro-mcp` (Maestro UI E2E for Android & iOS)
- **optional-auth**: `brave-search` (requires `BRAVE_API_KEY`), `tavily` (requires `TAVILY_API_KEY`)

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
- **Mobile MCP missing on Linux/Windows** — `xcodebuild-mcp` is macOS-only and is auto-skipped elsewhere. `maestro-mcp` works cross-platform but needs Maestro installed and a running emulator/simulator.
- **Hooks not firing** — confirm `~/.claude/settings.json` has a `hooks` block pointing at `~/.claude/hooks/claude-harness/*.sh`, and that those files are executable. `chx install-global` sets `chmod +x` automatically.
- **`/chx:kickoff` shows up as `/kickoff`** — older install left legacy top-level command files. Re-run `chx install-global`; it backs them up as `.bak` and removes the legacy entries.
- **Orchestrator hangs in background mode** — check `<repo>/.claude-harness/state/agent-runs/root/<session>.stderr.log` and `activity.jsonl`. `chx resume` detects the live PID and lets you respawn or take over in-session.
- **`run-agent` says "no registry"** — run `chx model-sync --builtin` once (or `chx model-sync` for a live fetch) to seed `~/.claude-harness/models/registry.json`.
- **Wrong tier picked** — re-run with `chx kickoff --tier MEDIUM "..."` (or `LIGHT`/`FULL`) to override the auto-classifier.

## Uninstall

```bash
npm uninstall -g claude-harness              # or: npm unlink -g claude-harness
# optional cleanup:
rm -rf ~/.claude/agents/{orchestrator,brief-architect,next-task-architect,researcher,web-crawler,implementer,verifier}.md
rm -rf ~/.claude/hooks/claude-harness
rm -rf ~/.claude/commands/chx
rm -rf ~/.claude-harness                     # model registry + secrets
# restore the pre-harness settings if you kept the backup:
mv ~/.claude/settings.json.bak ~/.claude/settings.json
```

Per-repo cleanup is just `rm -rf <repo>/.claude-harness`. `.claude/` in the repo stays untouched.
