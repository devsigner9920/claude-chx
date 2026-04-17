import fs from 'fs-extra';
import { repoPaths } from './paths.mjs';

export async function appendActivity(repo, event) {
  const p = repoPaths(repo);
  const line = JSON.stringify({ ts: new Date().toISOString(), ...event });
  await fs.ensureDir(p.stateDir);
  await fs.appendFile(p.activity, line + '\n');
}

export async function readActivityTail(repo, { limit = 50 } = {}) {
  const p = repoPaths(repo);
  if (!(await fs.pathExists(p.activity))) return [];
  const raw = await fs.readFile(p.activity, 'utf8');
  const lines = raw.split(/\r?\n/).filter(Boolean);
  return lines
    .slice(-limit)
    .map((l) => {
      try {
        return JSON.parse(l);
      } catch {
        return { ts: null, type: 'parse_error', payload: { raw: l } };
      }
    });
}
