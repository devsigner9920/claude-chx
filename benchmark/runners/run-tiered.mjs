#!/usr/bin/env node
// Runs all benchmark tasks through chx kickoff with auto-classification,
// then evaluates each. Compares tier selection, score, and time.
//
// Usage: node run-tiered.mjs [--tasks easy,medium,hard,very-hard]

import fs from 'fs';
import path from 'path';
import { execSync, spawnSync } from 'child_process';
import { fileURLToPath } from 'url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const benchmarkRoot = path.resolve(__dirname, '..');
const resultsDir = path.join(benchmarkRoot, 'results');
fs.mkdirSync(resultsDir, { recursive: true });

const taskArg = process.argv.find((a, i) => process.argv[i - 1] === '--tasks');
const tasks = taskArg ? taskArg.split(',') : ['easy', 'medium', 'hard', 'very-hard'];

const results = [];

for (const taskId of tasks) {
  const taskFile = path.join(benchmarkRoot, 'tasks', `${taskId}.json`);
  if (!fs.existsSync(taskFile)) {
    console.log(`  ⚠ ${taskId}: task file not found, skipping`);
    continue;
  }
  const task = JSON.parse(fs.readFileSync(taskFile, 'utf8'));
  const timeout = (task.timeout_seconds || 600) * 1000;
  const stamp = Date.now();
  const workDir = `/tmp/chx-bench-tiered-${taskId}-${stamp}`;

  console.log(`\n${'═'.repeat(60)}`);
  console.log(`  ${taskId}: ${task.name}`);
  console.log(`${'═'.repeat(60)}`);

  // Create workspace
  fs.mkdirSync(workDir, { recursive: true });
  execSync('git init -q', { cwd: workDir });

  // Run chx kickoff with auto-tier (for LIGHT, it blocks; for MEDIUM/FULL, spawns background)
  // We use --no-tui --yes to avoid interaction
  const startTime = Date.now();
  let exitCode = -1;
  let stdout = '';
  let stderr = '';

  // First: init the repo for chx
  try {
    execSync('chx init', { cwd: workDir, stdio: 'pipe', timeout: 30000 });
  } catch {}

  // Run kickoff
  const kickoffResult = spawnSync('chx', [
    'kickoff', '--yes', '--no-tui', task.prompt,
  ], {
    cwd: workDir,
    timeout: timeout + 60000, // extra 60s for brief generation
    stdio: ['ignore', 'pipe', 'pipe'],
    env: { ...process.env },
  });

  stdout = (kickoffResult.stdout || '').toString();
  stderr = (kickoffResult.stderr || '').toString();
  exitCode = kickoffResult.status ?? -1;

  // Extract tier from stdout
  const tierMatch = stdout.match(/complexity:\s*(LIGHT|MEDIUM|FULL)/);
  const tier = tierMatch ? tierMatch[1] : 'unknown';

  // For LIGHT mode, kickoff blocks and we're done.
  // For MEDIUM/FULL, an orchestrator was spawned in background.
  // Poll for completion.
  if (tier !== 'LIGHT') {
    console.log(`  tier=${tier}, orchestrator spawned. Polling for completion...`);
    const pollStart = Date.now();
    const pollTimeout = timeout;
    let completed = false;

    while (Date.now() - pollStart < pollTimeout) {
      try {
        const statusOut = execSync('chx status --json', {
          cwd: workDir, stdio: ['pipe', 'pipe', 'pipe'], timeout: 10000,
        }).toString();
        const status = JSON.parse(statusOut);
        if (status.root_status === 'complete' || status.root_status === 'completed') {
          completed = true;
          break;
        }
        if (status.root_status === 'failed' || status.root_status === 'paused') {
          break;
        }
      } catch {}

      // Check if orchestrator process is still alive
      try {
        const psOut = execSync('ps -ef | grep "claude -p" | grep -v grep | wc -l', {
          stdio: ['pipe', 'pipe', 'pipe'], timeout: 5000,
        }).toString().trim();
        if (psOut === '0') {
          // No claude -p running, orchestrator finished (or crashed)
          break;
        }
      } catch {}

      // Sleep 10s between polls
      spawnSync('sleep', ['10'], { timeout: 15000 });
    }
  }

  const elapsed = Date.now() - startTime;
  console.log(`  run done: tier=${tier} elapsed=${Math.round(elapsed / 1000)}s`);

  // Evaluate
  console.log(`  evaluating...`);
  const reportFile = path.join(resultsDir, `tiered-${taskId}-${stamp}.json`);
  try {
    execSync(`node ${path.join(benchmarkRoot, 'evaluators', 'evaluate.mjs')} ${taskFile} ${workDir} ${reportFile}`, {
      stdio: 'inherit',
      timeout: 120000,
    });
  } catch {}

  // Add metadata
  if (fs.existsSync(reportFile)) {
    const report = JSON.parse(fs.readFileSync(reportFile, 'utf8'));
    report.tier = tier;
    report.run_elapsed_ms = elapsed;
    report.workspace = workDir;
    fs.writeFileSync(reportFile, JSON.stringify(report, null, 2));
    results.push(report);
    console.log(`  ✓ ${report.pass}/${report.total} (${report.score_pct}%) tier=${tier} time=${Math.round(elapsed / 1000)}s`);
  } else {
    results.push({ task_id: taskId, tier, run_elapsed_ms: elapsed, pass: 0, total: 0, score_pct: 0 });
    console.log(`  ✗ evaluation failed`);
  }
}

// Summary
console.log(`\n${'═'.repeat(60)}`);
console.log(`  TIERED BENCHMARK SUMMARY`);
console.log(`${'═'.repeat(60)}\n`);
console.log(`  ${'Task'.padEnd(14)} ${'Tier'.padEnd(8)} ${'Score'.padEnd(14)} ${'Time'}`);
console.log(`  ${'─'.repeat(14)} ${'─'.repeat(8)} ${'─'.repeat(14)} ${'─'.repeat(8)}`);
for (const r of results) {
  const id = (r.task_id || '?').padEnd(14);
  const tier = (r.tier || '?').padEnd(8);
  const score = `${r.pass}/${r.total} (${r.score_pct}%)`.padEnd(14);
  const time = Math.round((r.run_elapsed_ms || 0) / 1000) + 's';
  console.log(`  ${id} ${tier} ${score} ${time}`);
}

const totalPass = results.reduce((a, r) => a + (r.pass || 0), 0);
const totalAll = results.reduce((a, r) => a + (r.total || 0), 0);
console.log(`\n  Total: ${totalPass}/${totalAll} (${totalAll > 0 ? Math.round(totalPass / totalAll * 100) : 0}%)`);
console.log('');
