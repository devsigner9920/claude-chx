/**
 * Classifies task complexity to decide the orchestration tier.
 *
 * LIGHT  → vanilla `claude -p` (no brief, no orchestrator, no subagents)
 * MEDIUM → orchestrator only (brief-architect + single orchestrator session, no subagent routing)
 * FULL   → complete pipeline (brief-architect → orchestrator → subagent routing → verifier gate)
 *
 * Classification is heuristic-first (zero LLM cost). An optional haiku call
 * can refine the heuristic when confidence is low.
 */

// Signal extractors — each returns a 0-1 score contributing to complexity.
const signals = [
  {
    name: 'tech_count',
    weight: 0.20,
    fn: (task) => {
      const techs = [
        /\b(python|python3|pip|poetry)\b/i,
        /\b(node|npm|pnpm|yarn|bun)\b/i,
        /\b(react|next\.?js|vue|svelte|angular|astro)\b/i,
        /\b(express|fastify|koa|hono|nest\.?js)\b/i,
        /\b(sqlite|postgres|mysql|mongo|redis|prisma|drizzle|better-sqlite3)\b/i,
        /\b(docker|kubernetes|terraform|ci\/cd|github.actions)\b/i,
        /\b(jwt|auth|oauth|bcrypt|passport|jsonwebtoken)\b/i,
        /\b(typescript|tsx?config|\.ts\b)/i,
        /\b(vitest|jest|pytest|mocha|playwright|supertest|unittest)\b/i,
        /\b(tailwind|css.modules|styled|html|css)\b/i,
        /\b(graphql|grpc|websocket|sse|cors)\b/i,
        /\b(monorepo|workspace|turborepo|nx)\b/i,
        /\b(swiftui|watchkit|xcode|ios|android|flutter)\b/i,
        /\b(webpack|vite|tsup|esbuild|rollup)\b/i,
        /\b(go|rust|cargo|java|spring)\b/i,
      ];
      const matched = techs.filter((r) => r.test(task)).length;
      if (matched === 0) return 0.0;
      if (matched === 1) return 0.15;
      if (matched <= 3) return 0.5;
      if (matched <= 5) return 0.75;
      return 1.0;
    },
  },
  {
    name: 'file_breadth',
    weight: 0.20,
    fn: (task) => {
      // Count distinct paths or directories mentioned
      const pathPatterns = task.match(/\b(?:src|lib|packages|test|tests|app|pages|components|routes|server|client|api|db|config|public)\b/gi) || [];
      const unique = new Set(pathPatterns.map((p) => p.toLowerCase()));
      if (unique.size <= 2) return 0.0;
      if (unique.size <= 5) return 0.4;
      if (unique.size <= 8) return 0.7;
      return 1.0;
    },
  },
  {
    name: 'criteria_count',
    weight: 0.15,
    fn: (task) => {
      // Count success criteria indicators
      const criteriaMarkers = (task.match(/성공.?기준|success.?criter|exit.?0|test.*pass|exits?\s+0|통과|return.?20[0-9]|파일.?존재|exists?/gi) || []).length;
      const bulletPoints = (task.match(/^[\s]*[-*•\d]+[\.\)]\s/gm) || []).length;
      const numberedSteps = (task.match(/\(\d+\)/g) || []).length;
      const count = Math.max(criteriaMarkers, bulletPoints, numberedSteps);
      if (count === 0) return 0.0;
      if (count <= 2) return 0.2;
      if (count <= 5) return 0.5;
      if (count <= 10) return 0.8;
      return 1.0;
    },
  },
  {
    name: 'research_needed',
    weight: 0.15,
    fn: (task) => {
      const researchIndicators = /조사|리서치|research|찾아|investigate|figure.out|공식.?문서|official.?doc|API.?스펙|specification|먼저.*파악|먼저.*확인|unknown|미지/i;
      return researchIndicators.test(task) ? 1.0 : 0.0;
    },
  },
  {
    name: 'cross_concern',
    weight: 0.15,
    fn: (task) => {
      // Cross-cutting concerns: auth+frontend, backend+infra, etc.
      const concerns = [
        /\b(frontend|client|html|ui)\b/i,
        /\b(backend|server|api|route)\b/i,
        /\b(database|db|schema|migration)\b/i,
        /\b(test|spec|verification)\b/i,
        /\b(deploy|docker|infra|ci)\b/i,
        /\b(auth|security|permission)\b/i,
      ];
      const matched = concerns.filter((r) => r.test(task)).length;
      if (matched <= 1) return 0.0;
      if (matched <= 2) return 0.3;
      if (matched <= 3) return 0.6;
      return 1.0;
    },
  },
  {
    name: 'task_length',
    weight: 0.15,
    fn: (task) => {
      const words = task.split(/\s+/).length;
      if (words < 15) return 0.0;
      if (words < 40) return 0.2;
      if (words < 100) return 0.5;
      if (words < 250) return 0.75;
      return 1.0;
    },
  },
];

/**
 * @param {string} task — raw task description
 * @returns {{ tier: 'LIGHT'|'MEDIUM'|'FULL', score: number, confidence: 'high'|'medium'|'low', breakdown: Record<string, number> }}
 */
export function classifyTask(task) {
  const breakdown = {};
  let totalScore = 0;

  for (const signal of signals) {
    const raw = signal.fn(task);
    const weighted = raw * signal.weight;
    breakdown[signal.name] = Math.round(raw * 100);
    totalScore += weighted;
  }

  const score = Math.round(totalScore * 100);

  // Tier thresholds (calibrated against benchmark tasks)
  let tier;
  if (score < 12) tier = 'LIGHT';
  else if (score < 35) tier = 'MEDIUM';
  else tier = 'FULL';

  // Confidence: if score is near a boundary (±8 points), it's less certain
  const nearBoundary = (Math.abs(score - 20) < 8) || (Math.abs(score - 50) < 8);
  const confidence = nearBoundary ? 'low' : score < 10 || score > 65 ? 'high' : 'medium';

  return { tier, score, confidence, breakdown };
}

/**
 * Format classification result as a human-readable string.
 */
export function formatClassification({ tier, score, confidence, breakdown }) {
  const bar = '█'.repeat(Math.round(score / 5)) + '░'.repeat(20 - Math.round(score / 5));
  const signals = Object.entries(breakdown)
    .map(([k, v]) => `${k}=${v}`)
    .join(' ');
  return `${tier} (score=${score}/100, confidence=${confidence}) ${bar}\n  ${signals}`;
}
