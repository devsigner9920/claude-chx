import path from 'node:path';
import os from 'node:os';
import fs from 'fs-extra';
import { fileURLToPath } from 'node:url';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

export const packageRoot = path.resolve(__dirname, '..', '..');
export const templatesDir = path.join(packageRoot, 'src', 'templates');

export const globalClaudeDir = path.join(os.homedir(), '.claude');
export const globalHarnessDir = path.join(os.homedir(), '.claude-harness');

export function repoPaths(repo) {
  const root = path.resolve(repo);
  const claudeDir = path.join(root, '.claude');
  const harnessDir = path.join(root, '.claude-harness');
  const stateDir = path.join(harnessDir, 'state');
  return {
    root,
    claudeDir,
    claudeSettings: path.join(claudeDir, 'settings.json'),
    claudeMd: path.join(claudeDir, 'CLAUDE.md'),
    harnessDir,
    stateDir,
    taskGraph: path.join(stateDir, 'task-graph.json'),
    activity: path.join(stateDir, 'activity.jsonl'),
    status: path.join(stateDir, 'status.json'),
    sessionSummary: path.join(stateDir, 'session-summary.md'),
    briefsDir: path.join(stateDir, 'briefs'),
    artifactsDir: path.join(stateDir, 'artifacts'),
    agentRunsDir: path.join(stateDir, 'agent-runs'),
    gitignore: path.join(root, '.gitignore'),
  };
}

export async function ensureRepoStateDirs(repo) {
  const p = repoPaths(repo);
  await fs.ensureDir(p.claudeDir);
  await fs.ensureDir(p.stateDir);
  await fs.ensureDir(p.briefsDir);
  await fs.ensureDir(p.artifactsDir);
  await fs.ensureDir(p.agentRunsDir);
  return p;
}
