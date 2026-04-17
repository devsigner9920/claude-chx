#!/usr/bin/env node
// Compares two evaluation reports (vanilla vs chx) and prints a side-by-side table.
//
// Usage: node compare.mjs <vanilla-report.json> <chx-report.json>

import fs from 'fs';

const vanillaFile = process.argv[2];
const chxFile = process.argv[3];

if (!vanillaFile || !chxFile) {
  console.error('Usage: node compare.mjs <vanilla-report.json> <chx-report.json>');
  process.exit(1);
}

const vanilla = JSON.parse(fs.readFileSync(vanillaFile, 'utf8'));
const chx = JSON.parse(fs.readFileSync(chxFile, 'utf8'));

const line = (w) => '─'.repeat(w);

console.log(`\n${'═'.repeat(72)}`);
console.log(`  BENCHMARK COMPARISON: ${vanilla.task_name}`);
console.log(`${'═'.repeat(72)}\n`);

console.log(`  ${''.padEnd(32)} ${'VANILLA'.padEnd(12)} ${'CHX'.padEnd(12)} ${'DELTA'}`);
console.log(`  ${line(32)} ${line(12)} ${line(12)} ${line(10)}`);
console.log(`  ${'Score'.padEnd(32)} ${(vanilla.score_pct + '%').padEnd(12)} ${(chx.score_pct + '%').padEnd(12)} ${chx.score_pct - vanilla.score_pct > 0 ? '+' : ''}${chx.score_pct - vanilla.score_pct}%`);
console.log(`  ${'Pass / Total'.padEnd(32)} ${(vanilla.pass + '/' + vanilla.total).padEnd(12)} ${(chx.pass + '/' + chx.total).padEnd(12)}`);

console.log(`\n  Per-criterion:\n`);
console.log(`  ${'ID'.padEnd(6)} ${'Description'.padEnd(38)} ${'V'.padEnd(6)} ${'C'.padEnd(6)} ${'Diff'}`);
console.log(`  ${line(6)} ${line(38)} ${line(6)} ${line(6)} ${line(8)}`);

const vanillaMap = Object.fromEntries(vanilla.results.map((r) => [r.id, r]));
const chxMap = Object.fromEntries(chx.results.map((r) => [r.id, r]));

const allIds = [...new Set([...Object.keys(vanillaMap), ...Object.keys(chxMap)])].sort();

let vWins = 0;
let cWins = 0;
let ties = 0;

for (const id of allIds) {
  const v = vanillaMap[id];
  const c = chxMap[id];
  const vPass = v ? (v.pass ? '✓' : '✗') : '—';
  const cPass = c ? (c.pass ? '✓' : '✗') : '—';
  let diff = '';
  if (vPass === cPass) { diff = '='; ties++; }
  else if (cPass === '✓') { diff = 'chx ▲'; cWins++; }
  else { diff = 'van ▲'; vWins++; }

  const desc = (v?.description || c?.description || '').slice(0, 38);
  console.log(`  ${id.padEnd(6)} ${desc.padEnd(38)} ${vPass.padEnd(6)} ${cPass.padEnd(6)} ${diff}`);
}

console.log(`\n  Summary: vanilla wins ${vWins}, chx wins ${cWins}, ties ${ties}`);

// Overall verdict
if (chx.score_pct > vanilla.score_pct) {
  console.log(`\n  ✓ chx outperforms vanilla by ${chx.score_pct - vanilla.score_pct} percentage points`);
} else if (chx.score_pct < vanilla.score_pct) {
  console.log(`\n  ✗ vanilla outperforms chx by ${vanilla.score_pct - chx.score_pct} percentage points`);
} else {
  console.log(`\n  = tied at ${vanilla.score_pct}%`);
}

console.log('');

// Output combined JSON for aggregation
const combined = {
  task_id: vanilla.task_id,
  task_name: vanilla.task_name,
  vanilla: { score_pct: vanilla.score_pct, pass: vanilla.pass, total: vanilla.total },
  chx: { score_pct: chx.score_pct, pass: chx.pass, total: chx.total },
  delta_pct: chx.score_pct - vanilla.score_pct,
  per_criterion: allIds.map((id) => ({
    id,
    vanilla_pass: vanillaMap[id]?.pass ?? null,
    chx_pass: chxMap[id]?.pass ?? null,
  })),
};

const outFile = `${vanilla.task_id}-comparison.json`;
fs.writeFileSync(outFile, JSON.stringify(combined, null, 2));
console.log(`  Combined report: ${outFile}`);
