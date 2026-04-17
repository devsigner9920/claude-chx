import fs from 'fs-extra';
import path from 'node:path';
import chalk from 'chalk';
import { execa } from 'execa';
import { globalHarnessDir } from '../core/paths.mjs';
import { saveRegistry, loadRegistry, selectModel } from '../core/modelRouter.mjs';

const REGISTRY_PATH = path.join(globalHarnessDir, 'models', 'registry.json');

// Fetch model data by running a claude -p query that uses WebFetch
async function fetchViaClaudeCli() {
  const prompt = `Fetch the latest model specifications from these sources and return ONLY valid JSON (no markdown, no explanation):

1. Anthropic: https://docs.anthropic.com/en/docs/about-claude/models — extract current models with model_id, pricing (input/output per Mtok), benchmarks, context_window, max_output, strengths
2. OpenAI: https://platform.openai.com/docs/models or https://openai.com/api/pricing — extract current models
3. Google: https://ai.google.dev/pricing — extract Gemini models

Return JSON format:
{"registry_version":"YYYY-MM-DD","models":[{"model_id":"...","provider":"anthropic|openai|google","display_name":"...","pricing":{"input_per_mtok_usd":N,"output_per_mtok_usd":N},"benchmarks":{"swe_bench_verified":N,...},"context_window":N,"max_output":N,"strengths":["..."],"speed_tier":"standard|fast","released":"YYYY-MM"},...]}

CRITICAL: Only include numbers you actually find on the pages. Omit any benchmark you cannot verify. Do NOT fabricate.`;

  try {
    const { stdout } = await execa('claude', [
      '-p', prompt,
      '--output-format', 'text',
      '--permission-mode', 'auto',
      '--model', 'sonnet',
    ], {
      timeout: 120_000,
      stdio: ['ignore', 'pipe', 'pipe'],
    });

    // Extract JSON from response (may be wrapped in markdown code block)
    let json = stdout.trim();
    const jsonMatch = json.match(/```(?:json)?\s*([\s\S]*?)```/);
    if (jsonMatch) json = jsonMatch[1].trim();
    // Try to find JSON object
    const objMatch = json.match(/\{[\s\S]*\}/);
    if (objMatch) json = objMatch[0];

    return JSON.parse(json);
  } catch (err) {
    return null;
  }
}

export async function modelSyncCommand({ useBuiltin = false } = {}) {
  console.log(chalk.cyan('• syncing model registry'));

  if (!useBuiltin) {
    console.log(chalk.gray('  fetching from provider docs via claude -p (sonnet, ~30s)...'));
    const fetched = await fetchViaClaudeCli();
    if (fetched && fetched.models?.length > 0) {
      await saveRegistry(fetched);
      console.log(chalk.green(`  ✓ saved ${fetched.models.length} models to ${REGISTRY_PATH}`));
      printSummary(fetched);
      return;
    }
    console.log(chalk.yellow('  · fetch failed or returned no data — falling back to built-in'));
  }

  // Fallback: use the built-in registry from the package
  const builtinPath = path.join(path.dirname(new URL(import.meta.url).pathname), '..', 'data', 'builtin-registry.json');
  if (await fs.pathExists(builtinPath)) {
    const builtin = await fs.readJson(builtinPath);
    await saveRegistry(builtin);
    console.log(chalk.green(`  ✓ saved built-in registry (${builtin.models?.length} models)`));
    printSummary(builtin);
  } else {
    console.log(chalk.red('  ✗ no built-in registry found — run with live fetch'));
  }
}

function printSummary(reg) {
  const byProvider = {};
  for (const m of reg.models || []) {
    byProvider[m.provider] = (byProvider[m.provider] || 0) + 1;
  }
  console.log(chalk.gray(`  version: ${reg.registry_version}`));
  for (const [p, c] of Object.entries(byProvider)) {
    console.log(chalk.gray(`  ${p}: ${c} models`));
  }

  // Show a quick routing preview
  console.log(chalk.cyan('\n  routing preview (balanced strategy):'));
  const taskTypes = ['orchestration', 'implementation', 'verification', 'research', 'crawling'];
  for (const tt of taskTypes) {
    selectModel({ taskType: tt, complexity: 'high', strategy: 'balanced', registry: reg })
      .then((pick) => {
        if (pick) console.log(chalk.gray(`    ${tt.padEnd(18)} → ${pick.display_name} ($${pick.cost_blended.toFixed(2)}/Mtok, score=${pick.score})`));
      });
  }
}
