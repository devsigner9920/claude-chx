import fs from 'fs-extra';
import { nanoid } from 'nanoid';
import { repoPaths } from './paths.mjs';
import { readJson } from './mergeJson.mjs';

export async function loadGraph(repo) {
  const p = repoPaths(repo);
  return readJson(p.taskGraph, null);
}

export async function saveGraph(repo, graph) {
  const p = repoPaths(repo);
  await fs.ensureDir(p.stateDir);
  await fs.writeJson(p.taskGraph, graph, { spaces: 2 });
}

export async function upsertNode(repo, patch) {
  const graph = (await loadGraph(repo)) || { nodes: {} };
  const id = patch.id || `task_${nanoid(8)}`;
  const now = new Date().toISOString();
  const existing = graph.nodes[id] || {
    id,
    parent_id: patch.parent_id ?? null,
    children: [],
    title: patch.title || 'untitled',
    expert_prompt_path: patch.expert_prompt_path || null,
    agent: patch.agent || null,
    status: patch.status || 'pending',
    created_at: now,
    started_at: null,
    completed_at: null,
    artifacts: [],
    notes: [],
    assumptions: [],
    verification: null,
  };
  const merged = { ...existing, ...patch, id };
  graph.nodes[id] = merged;

  if (merged.parent_id && graph.nodes[merged.parent_id]) {
    const parent = graph.nodes[merged.parent_id];
    if (!parent.children.includes(id)) parent.children.push(id);
  }
  if (!graph.root_task_id && !merged.parent_id) graph.root_task_id = id;

  await saveGraph(repo, graph);
  return merged;
}

export function summarizeGraph(graph) {
  const nodes = Object.values(graph?.nodes || {});
  const by = (s) => nodes.filter((n) => n.status === s).length;
  return {
    total: nodes.length,
    running: by('running') + by('in_progress'),
    complete: by('complete') + by('completed'),
    failed: by('failed'),
    paused: by('paused'),
    pending: by('pending'),
    root_status: graph?.nodes?.[graph?.root_task_id]?.status || graph?.status || 'pending',
  };
}
