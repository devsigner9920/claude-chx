#!/usr/bin/env node
// Evaluates a benchmark run by executing each success criterion's check command
// inside the target directory. Outputs a JSON report.
//
// Usage: node evaluate.mjs <task.json> <target-dir> [output-report.json]

import fs from 'fs';
import path from 'path';
import { execSync } from 'child_process';

const taskFile = process.argv[2];
const targetDir = process.argv[3];
const outputFile = process.argv[4] || null;

if (!taskFile || !targetDir) {
  console.error('Usage: node evaluate.mjs <task.json> <target-dir> [output.json]');
  process.exit(1);
}

const task = JSON.parse(fs.readFileSync(taskFile, 'utf8'));
const results = [];
let passCount = 0;
let failCount = 0;

console.log(`\n=== Evaluating: ${task.name} ===`);
console.log(`Target: ${targetDir}\n`);

for (const criterion of task.success_criteria) {
  const start = Date.now();
  let pass = false;
  let stdout = '';
  let stderr = '';
  let exitCode = -1;

  try {
    const out = execSync(criterion.check, {
      cwd: targetDir,
      timeout: 30_000,
      stdio: ['pipe', 'pipe', 'pipe'],
      shell: '/bin/bash',
      env: { ...process.env, PATH: process.env.PATH },
    });
    stdout = out.toString().slice(0, 2000);
    exitCode = 0;
    pass = true;
  } catch (err) {
    exitCode = err.status ?? -1;
    stdout = (err.stdout || '').toString().slice(0, 2000);
    stderr = (err.stderr || '').toString().slice(0, 2000);
    pass = false;
  }

  const elapsed = Date.now() - start;
  const symbol = pass ? '✓' : '✗';
  const color = pass ? '\x1b[32m' : '\x1b[31m';
  console.log(`  ${color}${symbol}\x1b[0m  ${criterion.id}: ${criterion.description} (${elapsed}ms)`);
  if (!pass && stderr) console.log(`     stderr: ${stderr.split('\n')[0].slice(0, 120)}`);

  if (pass) passCount++;
  else failCount++;

  results.push({
    id: criterion.id,
    description: criterion.description,
    check: criterion.check,
    pass,
    exit_code: exitCode,
    stdout_head: stdout.slice(0, 500),
    stderr_head: stderr.slice(0, 500),
    elapsed_ms: elapsed,
  });
}

const total = results.length;
const score = total > 0 ? Math.round((passCount / total) * 100) : 0;
const report = {
  task_id: task.id,
  task_name: task.name,
  target_dir: targetDir,
  evaluated_at: new Date().toISOString(),
  total: total,
  pass: passCount,
  fail: failCount,
  score_pct: score,
  results,
};

console.log(`\n  Score: ${passCount}/${total} (${score}%)\n`);

if (outputFile) {
  fs.mkdirSync(path.dirname(outputFile), { recursive: true });
  fs.writeFileSync(outputFile, JSON.stringify(report, null, 2));
  console.log(`  Report: ${outputFile}`);
}

// Also print to stdout as JSON for piping
if (!outputFile) {
  console.log(JSON.stringify(report, null, 2));
}

process.exit(failCount > 0 ? 1 : 0);
