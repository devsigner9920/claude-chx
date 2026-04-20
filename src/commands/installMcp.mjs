import chalk from 'chalk';
import { input } from '@inquirer/prompts';
import { CORE_MCPS, OPTIONAL_MCPS, MOBILE_MCPS, loadSecrets, saveSecret, listRegisteredMcps, ensureCoreMcps, ensureOptionalMcps, addMcp, SECRETS_FILE } from '../core/mcp.mjs';

function parseRegisteredNames(listOutput) {
  const names = new Set();
  for (const raw of (listOutput || '').split(/\r?\n/)) {
    const m = raw.match(/^([A-Za-z0-9_-]+):/);
    if (m) names.add(m[1]);
  }
  return [...names];
}

export async function installMcpCommand({ nonInteractive = false, scope = 'user' } = {}) {
  console.log(chalk.cyan('• installing MCP servers (core → mobile → optional-auth)'));
  const listOutput = await listRegisteredMcps();
  const existing = parseRegisteredNames(listOutput);
  if (existing.length) console.log(chalk.gray(`  already registered: ${existing.join(', ')}`));

  // Core
  const core = await ensureCoreMcps({ existing });
  for (const r of core) {
    const color = r.status.startsWith('installed') || r.status === 'already-registered' ? chalk.green : chalk.red;
    console.log(color(`  [core] ${r.name}: ${r.status}${r.detail ? ' — ' + r.detail : ''}`));
  }

  // Mobile
  const mobileResults = [];
  for (const server of MOBILE_MCPS) {
    if (existing.includes(server.name)) {
      mobileResults.push({ name: server.name, status: 'already-registered' });
      continue;
    }
    // Platform detection
    if (server.detect && !server.detect()) {
      mobileResults.push({ name: server.name, status: 'skipped', reason: 'platform not supported' });
      continue;
    }
    const res = await addMcp(server, { scope });
    mobileResults.push({
      name: server.name,
      status: res.ok ? 'installed' : 'failed',
      detail: res.ok ? undefined : res.stderr?.slice(0, 400),
    });
  }
  for (const r of mobileResults) {
    const color = r.status.startsWith('installed') || r.status === 'already-registered' ? chalk.green : r.status === 'skipped' ? chalk.yellow : chalk.red;
    console.log(color(`  [mob ] ${r.name}: ${r.status}${r.reason ? ' — ' + r.reason : ''}${r.detail ? ' — ' + r.detail : ''}`));
  }

  // Optional (auth-required)
  const secrets = await loadSecrets();
  if (!nonInteractive) {
    for (const server of OPTIONAL_MCPS) {
      if (existing.includes(server.name)) continue;
      const have = server.envKeys.every((k) => process.env[k] || secrets[k]);
      if (have) continue;
      for (const key of server.envKeys) {
        if (process.env[key] || secrets[key]) continue;
        const answer = await input({
          message: `${server.name}: ${key} (leave empty to skip)`,
          default: '',
        });
        if (answer.trim()) {
          await saveSecret(key, answer.trim());
          secrets[key] = answer.trim();
        }
      }
    }
  }

  const optional = await ensureOptionalMcps({ existing, secrets, interactive: !nonInteractive });
  for (const r of optional) {
    const color = r.status.startsWith('installed') || r.status === 'already-registered' ? chalk.green : r.status === 'skipped' ? chalk.yellow : chalk.red;
    console.log(color(`  [opt ] ${r.name}: ${r.status}${r.reason ? ' — ' + r.reason : ''}${r.detail ? ' — ' + r.detail : ''}`));
  }

  console.log(chalk.gray(`\n  secrets stored at ${SECRETS_FILE} (chmod 600)`));
}
