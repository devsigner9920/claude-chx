import fs from 'fs-extra';
import path from 'node:path';
import chalk from 'chalk';
import { templatesDir, repoPaths } from '../core/paths.mjs';

export async function exportCodexCommand({ repo = process.cwd() } = {}) {
  const p = repoPaths(repo);
  const srcDir = path.join(templatesDir, 'codex');
  if (!(await fs.pathExists(srcDir))) {
    console.log(chalk.red('• codex templates missing from package — reinstall claude-harness'));
    process.exitCode = 1;
    return;
  }

  const agentsMd = path.join(srcDir, 'AGENTS.md');
  const destAgentsMd = path.join(p.root, 'AGENTS.md');
  if (!(await fs.pathExists(destAgentsMd))) {
    await fs.copy(agentsMd, destAgentsMd);
    console.log(chalk.green(`  ✓ wrote ${destAgentsMd}`));
  } else {
    console.log(chalk.gray(`  · ${destAgentsMd} already exists, leaving untouched`));
  }

  const codexDir = path.join(p.root, '.codex');
  await fs.ensureDir(codexDir);
  await fs.copy(path.join(srcDir, 'config.toml'), path.join(codexDir, 'config.toml'), { overwrite: true });
  console.log(chalk.green(`  ✓ wrote ${codexDir}/config.toml`));

  const codexAgents = path.join(codexDir, 'agents');
  await fs.ensureDir(codexAgents);
  for (const f of await fs.readdir(path.join(srcDir, 'agents'))) {
    await fs.copy(path.join(srcDir, 'agents', f), path.join(codexAgents, f), { overwrite: true });
  }
  console.log(chalk.green(`  ✓ wrote ${codexAgents}/*`));

  console.log(chalk.cyan('\n• Codex companion files ready — runtime enforcement stays Claude-first.'));
}
