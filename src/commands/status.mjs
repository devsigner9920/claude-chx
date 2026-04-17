import fs from 'fs-extra';
import chalk from 'chalk';
import { repoPaths } from '../core/paths.mjs';
import { loadGraph, summarizeGraph } from '../core/graph.mjs';
import { readActivityTail } from '../core/activity.mjs';

export async function statusCommand({ repo = process.cwd(), json = false } = {}) {
  const p = repoPaths(repo);
  const graph = await loadGraph(repo);
  if (!graph) {
    if (json) {
      console.log(JSON.stringify({ ok: false, reason: 'not_initialized' }));
    } else {
      console.log(chalk.yellow('• not initialized — run `chx init`'));
    }
    process.exitCode = 1;
    return;
  }

  const summary = summarizeGraph(graph);
  const activity = await readActivityTail(repo, { limit: 5 });
  const statusSnapshot = (await fs.pathExists(p.status)) ? await fs.readJson(p.status) : null;

  const out = {
    session_id: graph.session_id,
    profile: graph.profile,
    budget: graph.budget,
    root_task_id: graph.root_task_id,
    ...summary,
    last_event: activity[activity.length - 1] || null,
    active_agents: statusSnapshot?.active_agents || [],
  };

  if (json) {
    console.log(JSON.stringify(out, null, 2));
    return;
  }

  console.log(chalk.cyan(`session ${out.session_id}`) + chalk.gray(`  profile=${out.profile}`));
  console.log(
    `root=${chalk.bold(out.root_status)}  total=${out.total}  running=${chalk.yellow(out.running)}  complete=${chalk.green(out.complete)}  failed=${chalk.red(out.failed)}  paused=${out.paused}`,
  );
  if (out.budget?.max_usd != null) {
    console.log(chalk.gray(`budget: $${out.budget.spent_usd || 0} / $${out.budget.max_usd}`));
  }
  if (out.active_agents.length) {
    console.log(chalk.gray(`active: ${out.active_agents.join(', ')}`));
  }
  if (out.last_event) {
    console.log(chalk.gray(`last : ${out.last_event.type} @ ${out.last_event.ts}`));
  }
}
