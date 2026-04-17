import fs from 'fs-extra';
import { repoPaths } from './paths.mjs';
import { loadGraph, saveGraph } from './graph.mjs';

export async function setBudget(repo, maxUsd) {
  const graph = (await loadGraph(repo)) || {};
  graph.budget = graph.budget || { spent_usd: 0 };
  graph.budget.max_usd = maxUsd;
  await saveGraph(repo, graph);
  return graph.budget;
}

export async function recordSpend(repo, amountUsd) {
  const graph = (await loadGraph(repo)) || {};
  graph.budget = graph.budget || { max_usd: null, spent_usd: 0 };
  graph.budget.spent_usd = Math.round((graph.budget.spent_usd + Number(amountUsd || 0)) * 1e6) / 1e6;
  await saveGraph(repo, graph);
  return graph.budget;
}
