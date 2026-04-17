import fs from 'fs-extra';
import path from 'node:path';
import chalk from 'chalk';
import { execa } from 'execa';
import { globalClaudeDir, globalHarnessDir, repoPaths } from '../core/paths.mjs';
import { claudeVersion, claudeAuthStatus } from '../core/claudeCli.mjs';

function mark(status) {
  if (status === 'ok') return chalk.green('✓');
  if (status === 'warn') return chalk.yellow('!');
  if (status === 'fail') return chalk.red('✗');
  return chalk.gray('·');
}

export async function doctorCommand({ repo = process.cwd() } = {}) {
  const checks = [];
  const push = (group, name, status, detail) => checks.push({ group, name, status, detail });

  // Node
  const nodeMajor = Number(process.versions.node.split('.')[0]);
  push('core', `node >= 20 (${process.versions.node})`, nodeMajor >= 20 ? 'ok' : 'fail');

  // Claude CLI
  const version = await claudeVersion();
  push('core', 'claude CLI', version ? 'ok' : 'fail', version || 'not on PATH');

  // Claude auth / mcp list
  const auth = await claudeAuthStatus();
  push('core', 'claude mcp list', auth.ok ? 'ok' : 'warn', auth.ok ? 'ready' : auth.reason);

  // Global assets
  const globalAgents = path.join(globalClaudeDir, 'agents');
  const expectedAgents = ['orchestrator.md', 'brief-architect.md', 'researcher.md', 'implementer.md', 'verifier.md'];
  let missingAgents = [];
  for (const a of expectedAgents) {
    if (!(await fs.pathExists(path.join(globalAgents, a)))) missingAgents.push(a);
  }
  push(
    'core',
    'global agents installed',
    missingAgents.length === 0 ? 'ok' : 'warn',
    missingAgents.length ? `missing: ${missingAgents.join(', ')} — run chx install-global` : globalAgents,
  );

  const globalHooks = path.join(globalClaudeDir, 'hooks', 'claude-harness');
  push('core', 'global hooks dir', (await fs.pathExists(globalHooks)) ? 'ok' : 'warn', globalHooks);

  const harnessDir = globalHarnessDir;
  push('fixable', '~/.claude-harness dir', (await fs.pathExists(harnessDir)) ? 'ok' : 'warn', harnessDir);

  // Repo scaffold
  const p = repoPaths(repo);
  push('core', 'repo .claude-harness/state', (await fs.pathExists(p.stateDir)) ? 'ok' : 'warn', p.stateDir);
  push('core', 'repo .claude dir', (await fs.pathExists(p.claudeDir)) ? 'ok' : 'warn', p.claudeDir);

  // MCP
  try {
    const { stdout } = await execa('claude', ['mcp', 'list'], { timeout: 15_000 });
    const registered = stdout.match(/^[A-Za-z0-9_-]+(?=:)/gm) || [];
    push('fixable', 'MCP core registered (context7/fetch/playwright)', registered.length >= 1 ? 'ok' : 'warn', registered.join(', ') || 'none');
  } catch (err) {
    push('fixable', 'claude mcp list', 'warn', err?.shortMessage || err?.message || 'failed');
  }

  // Task mode env injection reminder
  push('info', 'CLAUDE_CODE_ENABLE_TASKS env', process.env.CLAUDE_CODE_ENABLE_TASKS === '1' ? 'ok' : 'warn', process.env.CLAUDE_CODE_ENABLE_TASKS === '1' ? 'set' : 'kickoff sets this per-run');

  // Profile hint
  const { resolveProfile } = await import('../core/profile.mjs');
  const prof = await resolveProfile();
  push('info', `default profile → ${prof.profile}`, 'ok', prof.signals?.length ? `signals: ${prof.signals.join(', ')}` : 'no isolation signals');

  const groups = ['core', 'fixable', 'info'];
  for (const g of groups) {
    const rows = checks.filter((c) => c.group === g);
    if (!rows.length) continue;
    console.log(chalk.cyan(`\n[${g}]`));
    for (const r of rows) {
      console.log(`  ${mark(r.status)} ${r.name}${r.detail ? chalk.gray('  — ' + r.detail) : ''}`);
    }
  }

  const anyFail = checks.some((c) => c.group === 'core' && c.status === 'fail');
  if (anyFail) {
    console.log(chalk.red('\n• core checks failing — fix the above before running kickoff.'));
    process.exitCode = 1;
  } else {
    console.log(chalk.green('\n• core ok.'));
  }
}
