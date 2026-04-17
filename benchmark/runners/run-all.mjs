#!/usr/bin/env node
// Runs all benchmark tasks in both modes sequentially and generates comparison reports.
//
// Usage: node run-all.mjs [--tasks easy,medium,hard] [--skip-vanilla] [--skip-chx]

import { execSync } from 'child_process';
import fs from 'fs';
import path from 'path';
import { fileURLToPath } from 'url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const benchmarkRoot = path.resolve(__dirname, '..');

function parseArgs() {
  const args = { tasks: ['easy', 'medium', 'hard'], skipVanilla: false, skipChx: false };
  for (let i = 2; i < process.argv.length; i++) {
    if (process.argv[i] === '--tasks') args.tasks = process.argv[++i].split(',');
    if (process.argv[i] === '--skip-vanilla') args.skipVanilla = true;
    if (process.argv[i] === '--skip-chx') args.skipChx = true;
  }
  return args;
}

const { tasks, skipVanilla, skipChx } = parseArgs();
const runner = path.join(__dirname, 'run-benchmark.mjs');
const evaluatorCompare = path.join(benchmarkRoot, 'evaluators', 'compare.mjs');
const resultsDir = path.join(benchmarkRoot, 'results');
fs.mkdirSync(resultsDir, { recursive: true });

const runResults = {};

for (const taskId of tasks) {
  runResults[taskId] = {};

  for (const mode of ['vanilla', 'chx']) {
    if (mode === 'vanilla' && skipVanilla) { console.log(`  Skipping vanilla/${taskId}`); continue; }
    if (mode === 'chx' && skipChx) { console.log(`  Skipping chx/${taskId}`); continue; }

    console.log(`\n${'═'.repeat(60)}`);
    console.log(`  Running: ${taskId} / ${mode}`);
    console.log(`${'═'.repeat(60)}`);

    try {
      execSync(`node ${runner} --task ${taskId} --mode ${mode}`, {
        stdio: 'inherit',
        timeout: 900_000,
      });
    } catch (err) {
      console.log(`  ⚠ ${taskId}/${mode} runner exited with error`);
    }

    // Find the latest report for this task/mode
    const files = fs.readdirSync(resultsDir)
      .filter((f) => f.startsWith(`${taskId}-${mode}-`) && f.endsWith('.json'))
      .sort()
      .reverse();

    if (files.length) {
      runResults[taskId][mode] = path.join(resultsDir, files[0]);
    }
  }

  // Compare if both exist
  const v = runResults[taskId].vanilla;
  const c = runResults[taskId].chx;
  if (v && c) {
    console.log(`\n  Comparing ${taskId}...`);
    try {
      execSync(`node ${evaluatorCompare} ${v} ${c}`, { stdio: 'inherit', cwd: resultsDir });
    } catch {}
  }
}

// Final summary
console.log(`\n${'═'.repeat(60)}`);
console.log(`  FINAL SUMMARY`);
console.log(`${'═'.repeat(60)}\n`);

for (const taskId of tasks) {
  const v = runResults[taskId].vanilla;
  const c = runResults[taskId].chx;
  const vReport = v ? JSON.parse(fs.readFileSync(v, 'utf8')) : null;
  const cReport = c ? JSON.parse(fs.readFileSync(c, 'utf8')) : null;

  const vScore = vReport ? `${vReport.score_pct}%` : 'skip';
  const cScore = cReport ? `${cReport.score_pct}%` : 'skip';
  const delta = vReport && cReport ? `${cReport.score_pct - vReport.score_pct >= 0 ? '+' : ''}${cReport.score_pct - vReport.score_pct}%` : '—';
  const vTime = vReport ? `${Math.round(vReport.run_elapsed_ms / 1000)}s` : '—';
  const cTime = cReport ? `${Math.round(cReport.run_elapsed_ms / 1000)}s` : '—';

  console.log(`  ${taskId.padEnd(10)} vanilla=${vScore.padEnd(6)} (${vTime.padEnd(5)})  chx=${cScore.padEnd(6)} (${cTime.padEnd(5)})  delta=${delta}`);
}

console.log('');
