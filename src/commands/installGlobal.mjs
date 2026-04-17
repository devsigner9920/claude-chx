import fs from 'fs-extra';
import path from 'node:path';
import chalk from 'chalk';
import { templatesDir, globalClaudeDir, globalHarnessDir } from '../core/paths.mjs';
import { mergeJsonFile } from '../core/mergeJson.mjs';

async function copyDir(src, dest, { chmodExec = false } = {}) {
  if (!(await fs.pathExists(src))) return [];
  const entries = await fs.readdir(src, { withFileTypes: true });
  const copied = [];
  await fs.ensureDir(dest);
  for (const ent of entries) {
    const from = path.join(src, ent.name);
    const to = path.join(dest, ent.name);
    if (ent.isDirectory()) {
      copied.push(...(await copyDir(from, to, { chmodExec })));
      continue;
    }
    if (await fs.pathExists(to)) {
      try {
        await fs.copy(to, `${to}.bak`, { overwrite: true });
      } catch {}
    }
    await fs.copy(from, to, { overwrite: true });
    if (chmodExec) {
      try {
        await fs.chmod(to, 0o755);
      } catch {}
    }
    copied.push(to);
  }
  return copied;
}

export async function installGlobalCommand() {
  const globalTplDir = path.join(templatesDir, 'global');

  console.log(chalk.cyan(`• installing global assets to ${globalClaudeDir}`));
  await fs.ensureDir(globalClaudeDir);
  await fs.ensureDir(globalHarnessDir);

  const agentsOut = path.join(globalClaudeDir, 'agents');
  const hooksOut = path.join(globalClaudeDir, 'hooks', 'claude-harness');
  const commandsOut = path.join(globalClaudeDir, 'commands');

  const agentFiles = await copyDir(path.join(globalTplDir, 'agents'), agentsOut);
  console.log(chalk.green(`  ✓ ${agentFiles.length} agents → ${agentsOut}`));

  const hookFiles = await copyDir(path.join(globalTplDir, 'hooks'), hooksOut, { chmodExec: true });
  console.log(chalk.green(`  ✓ ${hookFiles.length} hooks → ${hooksOut}`));

  // v0.1 installed commands at the top level (e.g. ~/.claude/commands/kickoff.md).
  // v0.2 moves them under the chx/ namespace so they surface as `/chx:kickoff`.
  // Clean up the old top-level copies to avoid a duplicate `/kickoff`.
  const legacyNames = ['kickoff.md', 'resume.md', 'graph.md', 'monitor.md'];
  for (const name of legacyNames) {
    const legacy = path.join(commandsOut, name);
    if (await fs.pathExists(legacy)) {
      try {
        await fs.copy(legacy, `${legacy}.bak`, { overwrite: true });
      } catch {}
      await fs.remove(legacy);
    }
  }

  const commandFiles = await copyDir(path.join(globalTplDir, 'commands'), commandsOut);
  console.log(chalk.green(`  ✓ ${commandFiles.length} commands → ${commandsOut} (namespaced under chx/)`));

  const patchFile = path.join(globalTplDir, 'settings.patch.json');
  if (await fs.pathExists(patchFile)) {
    const patch = await fs.readJson(patchFile);
    // Rewrite hook command paths relative to the user home so they resolve regardless of cwd
    if (patch.hooks) {
      for (const evt of Object.values(patch.hooks)) {
        for (const group of evt) {
          for (const h of group.hooks || []) {
            if (typeof h.command === 'string') {
              h.command = h.command.replace('%HOME%', process.env.HOME || '~');
            }
          }
        }
      }
    }
    const settingsFile = path.join(globalClaudeDir, 'settings.json');
    await mergeJsonFile(settingsFile, patch);
    console.log(chalk.green(`  ✓ patched ${settingsFile}`));
  }

  console.log(chalk.cyan('\n• done. run `chx install-mcp` for core MCPs.'));
}
