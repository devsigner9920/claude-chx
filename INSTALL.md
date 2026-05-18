# Installing `claude-harness` on a new machine

Short checklist version of the README install section. Pick one of A/B/C/D to get the `chx` CLI, then run the two wiring commands.

## Prerequisites

- Node 20+
- `claude` CLI 2.1+ on `PATH`, already authenticated
- `python3` on `PATH` (hooks use it for atomic state updates)
- macOS / Linux

Verify:

```bash
node --version                # v20+
claude --version              # 2.1+
python3 --version             # 3.9+
```

## Step 1. Get the `chx` binary

### A. Dev checkout (fastest for iteration)

```bash
git clone <repo-url> ~/claude-harness
cd ~/claude-harness
npm install
npm link
```

### B. Packed tarball (no registry / no network)

On the dev machine:

```bash
cd ~/claude-harness
npm pack                      # → claude-harness-0.3.0.tgz
```

Ship `claude-harness-0.3.0.tgz` to the target machine (scp / usb / slack / email), then:

```bash
npm install -g ./claude-harness-0.3.0.tgz
```

### C. GitHub (once pushed)

```bash
npm install -g github:devsigner9920/claude-chx
# or pin:
npm install -g github:devsigner9920/claude-chx#v0.3.0
```

### D. npm registry (after `npm publish --access public`)

```bash
npm install -g claude-harness
```

Smoke-test either way:

```bash
chx --version                 # 0.3.0
```

## Step 2. Wire global assets (once per machine)

```bash
chx install-global            # → ~/.claude/{agents,hooks/claude-harness,commands/chx}
chx install-mcp               # → claude mcp add for core (context7/fetch/playwright) + mobile (xcodebuild-mcp on macOS, maestro-mcp)
chx model-sync --builtin      # → ~/.claude-harness/models/registry.json (used by `chx run-agent` dynamic routing)
```

Optional MCPs (`brave-search`, `tavily`) install only if the corresponding env var is set:

```bash
export BRAVE_API_KEY=...
export TAVILY_API_KEY=...
chx install-mcp               # or --non-interactive to skip prompts
```

Keys can also be stored in `~/.claude-harness/secrets.env` (chmod 600, `KEY="value"` per line).

## Step 3. Wire each repo (once per repo)

```bash
cd <repo>
chx init                      # .claude/ + .claude-harness/state/
chx doctor                    # verify everything is green
```

`chx init` is idempotent — it merges into existing `.claude/settings.json` and leaves an existing `.claude/CLAUDE.md` alone.

## Step 4. Run a task

Inside an interactive Claude Code session in the repo:

```
/chx:kickoff <your task description, with success criteria and constraints>
```

Or from a terminal for detached background mode:

```bash
chx kickoff "<task>"
chx monitor                   # live TUI
```

## Updating

- **A (`npm link`)**: `git pull && npm install` — the link keeps pointing at the checkout.
- **B (tarball)**: `npm pack` on dev side, re-ship, `npm install -g ./claude-harness-<ver>.tgz` on target (overwrites the previous install).
- **C (GitHub)**: `npm install -g github:<owner>/claude-harness` again — picks up the latest tag/commit.
- **D (npm)**: `npm install -g claude-harness@latest`.

After updating the package, re-run `chx install-global` (sync agents/hooks/commands) and `chx model-sync --builtin` (refresh the bundled model registry) so global assets match the new version. Repo state under `.claude-harness/` does **not** need to be reset — updates are additive.

## Uninstall

```bash
npm uninstall -g claude-harness     # or: npm unlink -g claude-harness
rm -rf ~/.claude/hooks/claude-harness
rm -rf ~/.claude/commands/chx
rm -f  ~/.claude/agents/{orchestrator,brief-architect,next-task-architect,researcher,web-crawler,implementer,verifier}.md
# restore the pre-harness settings if you kept the backup:
mv ~/.claude/settings.json.bak ~/.claude/settings.json
```

Per-repo: `rm -rf <repo>/.claude-harness` (the repo's `.claude/` stays untouched).
