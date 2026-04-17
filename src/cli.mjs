import { Command } from 'commander';
import chalk from 'chalk';
import { initCommand } from './commands/init.mjs';
import { installGlobalCommand } from './commands/installGlobal.mjs';
import { installMcpCommand } from './commands/installMcp.mjs';
import { kickoffCommand } from './commands/kickoff.mjs';
import { monitorCommand } from './commands/monitor.mjs';
import { statusCommand } from './commands/status.mjs';
import { doctorCommand } from './commands/doctor.mjs';
import { exportCodexCommand } from './commands/exportCodex.mjs';
import { resumeCommand } from './commands/resume.mjs';
import { modelSyncCommand } from './commands/modelSync.mjs';
import { runAgentCommand } from './commands/runAgent.mjs';

export async function run(argv) {
  const { packageRoot } = await import('./core/paths.mjs');
  const { default: fs } = await import('fs-extra');
  const pkg = await fs.readJson(packageRoot + '/package.json');

  const program = new Command();
  program
    .name('claude-harness')
    .alias('chx')
    .description('Repo-installable orchestration harness for Claude Code')
    .version(pkg.version);

  program
    .command('init [path]')
    .description('Scaffold .claude and .claude-harness in a repo')
    .option('--profile <profile>', 'balanced|frontier|reviewed', 'balanced')
    .option('--no-install-global', 'skip auto install-global suggestion')
    .action(async (repoPath, opts) => {
      await initCommand({ repo: repoPath || process.cwd(), ...opts });
    });

  program
    .command('install-global')
    .description('Install agents/hooks/commands to ~/.claude')
    .option('--force', 'overwrite even when no .bak can be saved')
    .action(async (opts) => {
      await installGlobalCommand(opts);
    });

  program
    .command('install-mcp')
    .description('Register core + optional MCP servers via claude mcp add')
    .option('--non-interactive', 'skip prompts for missing secrets')
    .option('--scope <scope>', 'user|project|local', 'user')
    .action(async (opts) => {
      await installMcpCommand(opts);
    });

  program
    .command('kickoff <task...>')
    .description('Interview + brief + launch orchestrator for a task')
    .option('--profile <profile>', 'balanced|frontier|reviewed')
    .option('--no-tui', 'skip auto TUI launch')
    .option('--remote', 'prefer remote Claude session (best-effort)')
    .option('--repo <path>', 'repo path', process.cwd())
    .option('--budget <usd>', 'optional spending cap', parseFloat)
    .option('--dry-run', 'print the claude command without running it')
    .option('-y, --yes', 'skip the interview even if stdin is a TTY')
    .option('--inline', 'generate brief + root task only; do not spawn a background orchestrator (use from inside an interactive Claude session)')
    .option('--tier <tier>', 'override auto-classification: LIGHT | MEDIUM | FULL')
    .action(async (task, opts) => {
      await kickoffCommand({ task: task.join(' '), ...opts });
    });

  program
    .command('monitor')
    .description('Launch Ink TUI against .claude-harness/state')
    .option('--repo <path>', 'repo path', process.cwd())
    .action(async (opts) => {
      await monitorCommand(opts);
    });

  program
    .command('status')
    .description('Print current status snapshot')
    .option('--repo <path>', 'repo path', process.cwd())
    .option('--json', 'emit raw JSON')
    .action(async (opts) => {
      await statusCommand(opts);
    });

  program
    .command('doctor')
    .description('Environment + scaffold sanity check')
    .option('--repo <path>', 'repo path', process.cwd())
    .action(async (opts) => {
      await doctorCommand(opts);
    });

  program
    .command('resume')
    .description('Show pending/running task tree and optionally respawn orchestrator')
    .option('--repo <path>', 'repo path', process.cwd())
    .option('--json', 'emit JSON')
    .option('--spawn', 'respawn a detached orchestrator to pick up pending work')
    .option('--profile <profile>', 'override profile when respawning')
    .action(async (opts) => {
      await resumeCommand(opts);
    });

  program
    .command('export-codex')
    .description('Emit AGENTS.md and .codex companion files')
    .option('--repo <path>', 'repo path', process.cwd())
    .action(async (opts) => {
      await exportCodexCommand(opts);
    });

  program
    .command('model-sync')
    .description('Fetch latest model specs from provider docs and update the local registry')
    .option('--builtin', 'use the built-in bundled registry instead of fetching live')
    .action(async (opts) => {
      await modelSyncCommand({ useBuiltin: opts.builtin });
    });

  program
    .command('run-agent <agent> <prompt>')
    .description('Run a single agent with auto-selected model from the registry')
    .option('--model <model>', 'override model selection')
    .option('--complexity <level>', 'low or high', 'high')
    .option('--strategy <strategy>', 'quality, balanced, or budget', 'balanced')
    .option('--providers <list>', 'comma-separated providers', 'anthropic')
    .option('--repo <path>', 'repo path', process.cwd())
    .option('--json', 'emit JSON output')
    .option('--dry-run', 'show selection without executing')
    .action(async (agent, prompt, opts) => {
      const providers = opts.providers.split(',').map((s) => s.trim());
      await runAgentCommand({ agent, prompt, ...opts, providers });
    });

  program.showHelpAfterError();

  try {
    await program.parseAsync(argv);
  } catch (err) {
    console.error(chalk.red(err?.stack || err?.message || err));
    process.exit(1);
  }
}
