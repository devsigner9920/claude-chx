import { execa } from 'execa';
import fs from 'fs-extra';
import path from 'node:path';

export async function resolveClaudeBin() {
  try {
    const { stdout } = await execa('which', ['claude']);
    return stdout.trim() || 'claude';
  } catch {
    return 'claude';
  }
}

export async function claudeVersion() {
  try {
    const bin = await resolveClaudeBin();
    const { stdout } = await execa(bin, ['--version']);
    return stdout.trim();
  } catch {
    return null;
  }
}

export async function claudeAuthStatus() {
  // There is no dedicated `claude auth status` in all versions. We treat the
  // presence of the binary plus absence of an obvious error when listing
  // mcp servers as "ready-ish". This is best-effort; doctor prints it as info.
  const bin = await resolveClaudeBin();
  try {
    await execa(bin, ['mcp', 'list'], { timeout: 10_000 });
    return { ok: true };
  } catch (err) {
    return { ok: false, reason: err?.shortMessage || err?.message || 'unknown' };
  }
}

// Baseline tool allowlist for orchestrator-style background sessions. This is
// additive to whatever is in the repo's .claude/settings.json; we just want to
// guarantee the core tools do not hit the permission classifier in a `-p` run
// where there is no human to approve.
export const DEFAULT_ORCHESTRATOR_TOOLS = [
  'Read',
  'Write',
  'Edit',
  'MultiEdit',
  'Glob',
  'Grep',
  'Bash',
  'Task',
  'Agent',
  'TaskCreate',
  'TaskUpdate',
  'TaskList',
  'TaskGet',
  'WebFetch',
  'WebSearch',
  'LSP',
  'ListMcpResourcesTool',
  'ReadMcpResourceTool',
];

export function kickoffArgs({
  prompt,
  agent,
  permissionMode,
  outputFormat = 'stream-json',
  includeHookEvents = true,
  verbose = true,
  extraAllowedTools = [],
  settingSources = 'user,project,local',
  addDirs = [],
  model = null,
  effort = null,
  extra = [],
}) {
  const args = ['-p', prompt];
  if (agent) args.push('--agent', agent);
  if (permissionMode) args.push('--permission-mode', permissionMode);
  if (outputFormat) args.push('--output-format', outputFormat);
  if (verbose) args.push('--verbose');
  if (includeHookEvents && outputFormat === 'stream-json') args.push('--include-hook-events');
  if (extraAllowedTools.length) args.push('--allowed-tools', extraAllowedTools.join(' '));
  if (settingSources) args.push('--setting-sources', settingSources);
  if (model) args.push('--model', model);
  if (effort) args.push('--effort', effort);
  for (const d of addDirs) args.push('--add-dir', d);
  args.push(...extra);
  return args;
}

export async function runClaudeBackground({
  cwd,
  args,
  env = {},
  logFile,
  stderrFile,
}) {
  const bin = await resolveClaudeBin();
  await fs.ensureDir(path.dirname(logFile));
  const out = fs.createWriteStream(logFile, { flags: 'a' });
  const err = fs.createWriteStream(stderrFile || logFile + '.err', { flags: 'a' });
  const child = execa(bin, args, {
    cwd,
    env: { ...process.env, ...env },
    stdio: ['ignore', 'pipe', 'pipe'],
    detached: true,
    cleanup: false,
    reject: false,
  });
  child.stdout?.pipe(out);
  child.stderr?.pipe(err);
  child.unref?.();
  return { pid: child.pid, logFile, stderrFile: stderrFile || logFile + '.err' };
}
