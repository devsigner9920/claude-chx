import fs from 'fs-extra';
import path from 'node:path';
import { globalHarnessDir } from './paths.mjs';

const REGISTRY_PATH = path.join(globalHarnessDir, 'models', 'registry.json');

// Task type → required model capabilities mapping
const TASK_CAPABILITY_MAP = {
  orchestration: ['complex_reasoning', 'agentic_coding', 'tool_use'],
  implementation: ['code_generation', 'agentic_coding'],
  verification: ['code_generation', 'reasoning'],
  research: ['reasoning', 'long_context'],
  crawling: ['fast', 'cost_effective'],
  brief_synthesis: ['reasoning', 'code_generation'],
  planning: ['complex_reasoning', 'reasoning'],
  simple_edit: ['fast', 'cost_effective'],
};

// Benchmark keys relevant to each task type (for scoring)
const TASK_BENCHMARK_MAP = {
  orchestration: ['swe_bench_verified', 'terminal_bench_2_0', 'mcp_atlas'],
  implementation: ['swe_bench_verified', 'humaneval', 'aider_polyglot'],
  verification: ['swe_bench_verified', 'gpqa_diamond', 'gpqa'],
  research: ['gpqa_diamond', 'gpqa', 'mmmlu', 'mmmu'],
  crawling: [],
  brief_synthesis: ['gpqa_diamond', 'gpqa', 'mmmlu'],
  planning: ['gpqa_diamond', 'swe_bench_verified'],
  simple_edit: ['swe_bench_verified'],
};

export async function loadRegistry() {
  if (!(await fs.pathExists(REGISTRY_PATH))) return null;
  try {
    return await fs.readJson(REGISTRY_PATH);
  } catch {
    return null;
  }
}

export async function saveRegistry(registry) {
  await fs.ensureDir(path.dirname(REGISTRY_PATH));
  await fs.writeJson(REGISTRY_PATH, registry, { spaces: 2 });
}

function normalizePrice(model) {
  // Normalize to a single input/output price regardless of tiered pricing
  const p = model.pricing || {};
  const input = p.input_per_mtok_usd ?? p.input_per_mtok_usd_lte_200k ?? 999;
  const output = p.output_per_mtok_usd ?? p.output_per_mtok_usd_lte_200k ?? 999;
  return { input, output, blended: input * 0.3 + output * 0.7 }; // weight output more (agents are verbose)
}

function benchmarkScore(model, taskType) {
  const keys = TASK_BENCHMARK_MAP[taskType] || [];
  const benchmarks = model.benchmarks || {};
  const scores = keys.map((k) => benchmarks[k]).filter((v) => typeof v === 'number');
  if (scores.length === 0) return 0;
  return scores.reduce((a, b) => a + b, 0) / scores.length;
}

function capabilityMatch(model, taskType) {
  const required = TASK_CAPABILITY_MAP[taskType] || [];
  if (required.length === 0) return 1;
  const strengths = new Set(model.strengths || []);
  const matched = required.filter((r) => strengths.has(r)).length;
  return matched / required.length;
}

/**
 * Select the best model for a given task.
 *
 * @param {object} options
 * @param {string} options.taskType — one of: orchestration, implementation, verification, research, crawling, brief_synthesis, planning, simple_edit
 * @param {string} options.complexity — "low" | "high"
 * @param {string} options.strategy — "quality" (pick highest benchmark) | "balanced" (best quality/cost) | "budget" (cheapest that qualifies)
 * @param {string[]} [options.providers] — filter by provider: ["anthropic", "openai", "google"]
 * @param {number} [options.minBenchmark] — minimum average benchmark score (0-100)
 * @param {object} [options.registry] — pre-loaded registry (otherwise loads from disk)
 * @returns {Promise<{model_id: string, provider: string, display_name: string, reason: string, score: number, cost: number} | null>}
 */
export async function selectModel({
  taskType = 'implementation',
  complexity = 'high',
  strategy = 'balanced',
  providers = ['anthropic', 'openai', 'google'],
  minBenchmark = 0,
  registry = null,
} = {}) {
  const reg = registry || (await loadRegistry());
  if (!reg || !reg.models?.length) return null;

  const providerSet = new Set(providers);
  const candidates = reg.models
    .filter((m) => providerSet.has(m.provider))
    .map((m) => {
      const price = normalizePrice(m);
      const bench = benchmarkScore(m, taskType);
      const capMatch = capabilityMatch(m, taskType);
      // Weighted quality score — strategy-dependent weights applied later.
      // Base quality: benchmark-heavy (benchmarks are quantitative, tags are fuzzy)
      const quality = bench * 0.8 + capMatch * 100 * 0.2;
      // Cost efficiency: quality per dollar (higher is better)
      const efficiency = price.blended > 0 ? quality / price.blended : 0;
      return { ...m, _price: price, _bench: bench, _capMatch: capMatch, _quality: quality, _efficiency: efficiency };
    })
    .filter((m) => m._bench >= minBenchmark || minBenchmark === 0);

  if (candidates.length === 0) return null;

  let sorted;
  if (complexity === 'low' || strategy === 'budget') {
    // For low complexity or budget: cheapest model (no capMatch filter — all models qualify)
    sorted = candidates.sort((a, b) => a._price.blended - b._price.blended);
  } else if (strategy === 'quality') {
    // For quality: highest BENCHMARK score, capability match as tiebreaker only
    sorted = candidates.sort((a, b) => {
      const benchDiff = b._bench - a._bench;
      if (Math.abs(benchDiff) > 2) return benchDiff; // >2pt benchmark gap is decisive
      return b._capMatch - a._capMatch; // tiebreaker
    });
  } else {
    // Balanced: best efficiency (quality / cost)
    sorted = candidates.sort((a, b) => b._efficiency - a._efficiency);
  }

  const pick = sorted[0];
  if (!pick) return null;

  return {
    model_id: pick.model_id,
    provider: pick.provider,
    display_name: pick.display_name,
    reason: `taskType=${taskType} complexity=${complexity} strategy=${strategy} → quality=${pick._quality.toFixed(1)} cost=$${pick._price.blended.toFixed(2)}/Mtok efficiency=${pick._efficiency.toFixed(1)}`,
    score: Math.round(pick._quality),
    cost_blended: pick._price.blended,
    benchmarks_used: pick._bench,
  };
}

/**
 * Map chx agent names to task types for auto-routing.
 */
export function agentToTaskType(agentName) {
  const map = {
    orchestrator: 'orchestration',
    'brief-architect': 'brief_synthesis',
    'next-task-architect': 'planning',
    researcher: 'research',
    'web-crawler': 'crawling',
    implementer: 'implementation',
    verifier: 'verification',
  };
  return map[agentName] || 'implementation';
}

/**
 * Convert a registry model_id to the correct `claude --model` CLI value.
 * Uses full model IDs for version precision (not aliases like "opus" which
 * shift over time). Falls back to alias if the ID isn't recognized.
 */
export function modelIdToCliFlag(modelId) {
  // Full Claude model IDs are passed directly — the CLI accepts them.
  if (modelId.startsWith('claude-')) return modelId;
  // Alias fallback
  if (modelId.includes('opus')) return 'opus';
  if (modelId.includes('sonnet')) return 'sonnet';
  if (modelId.includes('haiku')) return 'haiku';
  return modelId;
}

/**
 * Get a human-readable summary of why a model was selected.
 */
export function routingSummary(pick) {
  if (!pick) return 'no model selected';
  const version = pick.model_id.match(/(\d[\d.-]+)/)?.[1] || '';
  return `${pick.display_name} (v${version}) — score=${pick.score}, $${pick.cost_blended.toFixed(2)}/Mtok`;
}

/**
 * Auto-select model for a chx agent + complexity.
 * Always scoped to anthropic (multi-provider excluded from v0.3).
 */
export async function routeAgent(agentName, { complexity = 'high', strategy = 'balanced' } = {}) {
  const taskType = agentToTaskType(agentName);
  // Verifier always uses quality strategy (accuracy matters most)
  const effectiveStrategy = agentName === 'verifier' ? 'quality' : strategy;
  // Web-crawler always uses budget strategy
  const finalStrategy = agentName === 'web-crawler' ? 'budget' : effectiveStrategy;
  // Researcher uses budget for low complexity, balanced otherwise
  const researcherStrategy = agentName === 'researcher' && complexity === 'low' ? 'budget' : finalStrategy;

  return selectModel({
    taskType,
    complexity,
    strategy: agentName === 'researcher' ? researcherStrategy : finalStrategy,
    providers: ['anthropic'], // v0.3: anthropic only
  });
}
