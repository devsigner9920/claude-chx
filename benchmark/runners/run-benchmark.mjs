#!/usr/bin/env node
// Runs a single benchmark task in either vanilla or chx mode.
//
// Usage:
//   node run-benchmark.mjs --task easy --mode vanilla [--timeout 120]
//   node run-benchmark.mjs --task medium --mode chx [--timeout 300]
//
// Creates a temp repo, runs the task, evaluates, outputs report.

import fs from 'fs';
import path from 'path';
import { execSync, spawnSync } from 'child_process';
import { fileURLToPath } from 'url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const benchmarkRoot = path.resolve(__dirname, '..');

function parseArgs() {
  const args = { task: null, mode: null, timeout: null };
  for (let i = 2; i < process.argv.length; i++) {
    if (process.argv[i] === '--task') args.task = process.argv[++i];
    if (process.argv[i] === '--mode') args.mode = process.argv[++i];
    if (process.argv[i] === '--timeout') args.timeout = parseInt(process.argv[++i], 10);
  }
  return args;
}

const { task: taskId, mode, timeout: userTimeout } = parseArgs();
if (!taskId || !mode || !['vanilla', 'chx'].includes(mode)) {
  console.error('Usage: node run-benchmark.mjs --task <easy|medium|hard> --mode <vanilla|chx> [--timeout <sec>]');
  process.exit(1);
}

const taskFile = path.join(benchmarkRoot, 'tasks', `${taskId}.json`);
if (!fs.existsSync(taskFile)) {
  console.error(`Task file not found: ${taskFile}`);
  process.exit(1);
}
const task = JSON.parse(fs.readFileSync(taskFile, 'utf8'));
const timeout = (userTimeout || task.timeout_seconds || 300) * 1000;

// Create isolated workspace
const stamp = Date.now();
const workDir = `/tmp/chx-bench-${taskId}-${mode}-${stamp}`;
fs.mkdirSync(workDir, { recursive: true });
execSync('git init -q', { cwd: workDir });

console.log(`\n══════════════════════════════════════════════`);
console.log(`  Benchmark: ${task.name}`);
console.log(`  Mode:      ${mode}`);
console.log(`  Workspace: ${workDir}`);
console.log(`  Timeout:   ${timeout / 1000}s`);
console.log(`══════════════════════════════════════════════\n`);

const startTime = Date.now();
let runExitCode = -1;
let runStdout = '';
let runStderr = '';

try {
  if (mode === 'vanilla') {
    // Direct claude -p with the task prompt
    const result = spawnSync('claude', [
      '-p', task.prompt,
      '--permission-mode', 'auto',
      '--output-format', 'text',
      '--verbose',
      '--add-dir', workDir,
    ], {
      cwd: workDir,
      timeout,
      stdio: ['ignore', 'pipe', 'pipe'],
      env: { ...process.env, CLAUDE_CODE_ENABLE_TASKS: '1' },
    });
    runExitCode = result.status ?? -1;
    runStdout = (result.stdout || '').toString().slice(-5000);
    runStderr = (result.stderr || '').toString().slice(-3000);
  } else {
    // chx kickoff --inline to create brief, then chx kickoff (background) + wait
    // Step 1: init repo for chx
    execSync('chx init', { cwd: workDir, stdio: 'pipe' });

    // Step 2: run inline kickoff to generate brief + root task
    // Then run a full claude -p with orchestrator agent for fair comparison
    const briefResult = spawnSync('chx', [
      'kickoff', '--inline', '--yes', '--no-tui', '--profile', 'balanced', task.prompt,
    ], {
      cwd: workDir,
      timeout: 180_000,
      stdio: ['ignore', 'pipe', 'pipe'],
      env: { ...process.env },
    });

    if (briefResult.status !== 0) {
      console.log('  ⚠ chx kickoff --inline failed, falling back to direct brief');
    }

    // Read the brief to construct orchestrator prompt
    const briefPath = path.join(workDir, '.claude-harness', 'state', 'briefs', 'root.json');
    let brief = null;
    try {
      brief = JSON.parse(fs.readFileSync(briefPath, 'utf8'));
    } catch {}

    // Read graph for root task id
    const graphPath = path.join(workDir, '.claude-harness', 'state', 'task-graph.json');
    let graph = null;
    try {
      graph = JSON.parse(fs.readFileSync(graphPath, 'utf8'));
    } catch {}

    const rootTaskId = graph?.root_task_id || 'task_bench';
    const orchestratorPrompt = brief
      ? [
          `# Root task (${rootTaskId})`,
          `Repo: ${workDir}`,
          `Profile: balanced`,
          '',
          'Expert brief:',
          '```json',
          JSON.stringify(brief, null, 2),
          '```',
          '',
          'Runtime rules:',
          '- Use TaskCreate/TaskUpdate actively.',
          '- Spawn subagents via Task tool (researcher, implementer, verifier).',
          '- Never fabricate data.',
          '- Verification: run real checks via verifier. Do not self-declare.',
          '- Do not stop until all success criteria are verified PASS.',
        ].join('\n')
      : task.prompt;

    // Step 3: run orchestrator
    const result = spawnSync('claude', [
      '-p', orchestratorPrompt,
      '--agent', 'orchestrator',
      '--permission-mode', 'auto',
      '--output-format', 'text',
      '--verbose',
      '--allowed-tools', 'Read Write Edit Bash Glob Grep Task TaskCreate TaskUpdate TaskList TaskGet WebFetch WebSearch',
      '--setting-sources', 'user,project,local',
      '--add-dir', workDir,
    ], {
      cwd: workDir,
      timeout,
      stdio: ['ignore', 'pipe', 'pipe'],
      env: { ...process.env, CLAUDE_CODE_ENABLE_TASKS: '1', CLAUDE_HARNESS_REPO: workDir },
    });
    runExitCode = result.status ?? -1;
    runStdout = (result.stdout || '').toString().slice(-5000);
    runStderr = (result.stderr || '').toString().slice(-3000);
  }
} catch (err) {
  runStderr = err.message || 'unknown error';
  if (err.message?.includes('TIMEOUT') || err.message?.includes('timed out')) {
    runExitCode = 124;
  }
}

const elapsed = Date.now() - startTime;
console.log(`\n  Run completed: exit=${runExitCode} elapsed=${Math.round(elapsed / 1000)}s`);

// Evaluate
console.log(`\n  Running evaluation...`);
const reportFile = path.join(benchmarkRoot, 'results', `${taskId}-${mode}-${stamp}.json`);
try {
  execSync(`node ${path.join(benchmarkRoot, 'evaluators', 'evaluate.mjs')} ${taskFile} ${workDir} ${reportFile}`, {
    stdio: 'inherit',
    timeout: 120_000,
  });
} catch {}

// Append run metadata to report
if (fs.existsSync(reportFile)) {
  const report = JSON.parse(fs.readFileSync(reportFile, 'utf8'));
  report.mode = mode;
  report.run_exit_code = runExitCode;
  report.run_elapsed_ms = elapsed;
  report.workspace = workDir;
  report.stdout_tail = runStdout.slice(-2000);
  fs.writeFileSync(reportFile, JSON.stringify(report, null, 2));
  console.log(`\n  Final report: ${reportFile}`);
  console.log(`  Score: ${report.pass}/${report.total} (${report.score_pct}%)`);
  console.log(`  Elapsed: ${Math.round(elapsed / 1000)}s`);
}

console.log(`\n  Workspace preserved at: ${workDir}\n`);
