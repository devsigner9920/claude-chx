import { execa } from 'execa';
import fs from 'fs-extra';
import path from 'node:path';
import { globalHarnessDir } from './paths.mjs';

export const CORE_MCPS = [
  {
    name: 'context7',
    transport: 'stdio',
    command: 'npx',
    args: ['-y', '@upstash/context7-mcp'],
    env: {},
    authRequired: false,
  },
  {
    name: 'fetch',
    transport: 'stdio',
    command: 'uvx',
    args: ['mcp-server-fetch'],
    env: {},
    authRequired: false,
    fallback: {
      command: 'npx',
      args: ['-y', '@kazuph/mcp-fetch'],
    },
  },
  {
    name: 'playwright',
    transport: 'stdio',
    command: 'npx',
    args: ['-y', '@playwright/mcp@latest'],
    env: {},
    authRequired: false,
  },
];

export const MOBILE_MCPS = [
  {
    name: 'xcodebuild-mcp',
    transport: 'stdio',
    command: 'npx',
    args: ['-y', 'xcodebuildmcp@latest', 'mcp'],
    env: {},
    authRequired: false,
    detect: () => process.platform === 'darwin', // macOS only (Xcode required)
  },
  {
    name: 'maestro-mcp',
    transport: 'stdio',
    command: 'npx',
    args: ['-y', 'paisanos-maestro-mcp@latest'],
    env: {},
    authRequired: false,
    detect: () => true, // works on macOS + Linux
  },
];

export const OPTIONAL_MCPS = [
  {
    name: 'brave-search',
    transport: 'stdio',
    command: 'npx',
    args: ['-y', '@modelcontextprotocol/server-brave-search'],
    envKeys: ['BRAVE_API_KEY'],
    authRequired: true,
  },
  {
    name: 'tavily',
    transport: 'stdio',
    command: 'npx',
    args: ['-y', 'tavily-mcp@latest'],
    envKeys: ['TAVILY_API_KEY'],
    authRequired: true,
  },
];

export const SECRETS_FILE = path.join(globalHarnessDir, 'secrets.env');

export async function loadSecrets() {
  if (!(await fs.pathExists(SECRETS_FILE))) return {};
  const raw = await fs.readFile(SECRETS_FILE, 'utf8');
  const out = {};
  for (const line of raw.split(/\r?\n/)) {
    const m = line.match(/^\s*([A-Z0-9_]+)\s*=\s*(.*)\s*$/);
    if (!m) continue;
    let val = m[2];
    if (val.startsWith('"') && val.endsWith('"')) val = val.slice(1, -1);
    out[m[1]] = val;
  }
  return out;
}

export async function saveSecret(key, value) {
  await fs.ensureDir(globalHarnessDir);
  const current = await loadSecrets();
  current[key] = value;
  const body = Object.entries(current)
    .map(([k, v]) => `${k}="${String(v).replace(/"/g, '\\"')}"`)
    .join('\n') + '\n';
  await fs.writeFile(SECRETS_FILE, body, { mode: 0o600 });
  try {
    await fs.chmod(SECRETS_FILE, 0o600);
  } catch {}
}

export async function listRegisteredMcps() {
  try {
    const { stdout } = await execa('claude', ['mcp', 'list'], { timeout: 15_000 });
    return stdout;
  } catch (err) {
    return '';
  }
}

export async function addMcp(server, { envValues = {}, scope = 'user' } = {}) {
  // Order matters for `claude mcp add`: the server name must come immediately
  // after `add`, then the flags, then `--`, then the stdio command.
  //   claude mcp add <name> [--scope user] [-e KEY=VALUE] -- <command> <args...>
  const args = ['mcp', 'add', server.name];
  if (scope) args.push('--scope', scope);
  if (server.transport && server.transport !== 'stdio') args.push('--transport', server.transport);
  for (const [k, v] of Object.entries(envValues)) {
    if (v == null || v === '') continue;
    args.push('-e', `${k}=${v}`);
  }
  args.push('--');
  args.push(server.command, ...(server.args || []));
  const res = await execa('claude', args, { reject: false });
  return { ok: res.exitCode === 0, stdout: res.stdout, stderr: res.stderr };
}

export async function ensureCoreMcps({ existing }) {
  const results = [];
  for (const server of CORE_MCPS) {
    if (existing.includes(server.name)) {
      results.push({ name: server.name, status: 'already-registered' });
      continue;
    }
    const primary = await addMcp(server);
    if (primary.ok) {
      results.push({ name: server.name, status: 'installed' });
      continue;
    }
    if (server.fallback) {
      const fb = await addMcp({ ...server, ...server.fallback });
      if (fb.ok) {
        results.push({ name: server.name, status: 'installed-fallback' });
        continue;
      }
    }
    results.push({ name: server.name, status: 'failed', detail: primary.stderr?.slice(0, 400) });
  }
  return results;
}

export async function ensureOptionalMcps({ existing, secrets, interactive }) {
  const results = [];
  for (const server of OPTIONAL_MCPS) {
    if (existing.includes(server.name)) {
      results.push({ name: server.name, status: 'already-registered' });
      continue;
    }
    const envValues = {};
    let missing = false;
    for (const key of server.envKeys) {
      const raw = process.env[key] ?? secrets[key];
      const value = typeof raw === 'string' ? raw.trim() : raw;
      if (!value) {
        missing = true;
        break;
      }
      envValues[key] = value;
    }
    if (missing) {
      results.push({
        name: server.name,
        status: 'skipped',
        reason: `missing ${server.envKeys.join(', ')} in env or ${SECRETS_FILE}`,
      });
      continue;
    }
    const res = await addMcp(server, { envValues });
    results.push({
      name: server.name,
      status: res.ok ? 'installed' : 'failed',
      detail: res.ok ? undefined : res.stderr?.slice(0, 400),
    });
  }
  return results;
}
