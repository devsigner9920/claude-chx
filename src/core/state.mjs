import fs from 'fs-extra';
import path from 'node:path';
import { nanoid } from 'nanoid';
import { ensureRepoStateDirs, repoPaths } from './paths.mjs';

export async function initState(repo, { profile = 'balanced' } = {}) {
  const p = await ensureRepoStateDirs(repo);

  const sessionId = `sess_${nanoid(10)}`;
  const now = new Date().toISOString();

  const graph = {
    version: 1,
    session_id: sessionId,
    root_task_id: null,
    status: 'pending',
    profile,
    budget: { max_usd: null, spent_usd: 0 },
    created_at: now,
    nodes: {},
  };

  await fs.writeJson(p.taskGraph, graph, { spaces: 2 });
  await fs.outputFile(p.activity, '');
  await fs.writeJson(p.status, {
    session_id: sessionId,
    profile,
    root_status: 'pending',
    total: 0,
    running: 0,
    complete: 0,
    failed: 0,
    paused: 0,
    active_agents: [],
    last_event: null,
    updated_at: now,
  }, { spaces: 2 });
  await fs.outputFile(p.sessionSummary, `# Session ${sessionId}\n\nProfile: ${profile}\nCreated: ${now}\n\n_No activity yet._\n`);

  return { paths: p, sessionId };
}

export async function resetGitignore(repo) {
  const p = repoPaths(repo);
  const marker = '.claude-harness/state/';
  let current = '';
  if (await fs.pathExists(p.gitignore)) current = await fs.readFile(p.gitignore, 'utf8');
  if (current.split(/\r?\n/).some((l) => l.trim() === marker)) return false;
  const next = current.endsWith('\n') || current === '' ? current : current + '\n';
  await fs.outputFile(p.gitignore, next + `${marker}\n`);
  return true;
}
