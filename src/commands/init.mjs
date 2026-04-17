import fs from 'fs-extra';
import path from 'node:path';
import chalk from 'chalk';
import { templatesDir, repoPaths, ensureRepoStateDirs } from '../core/paths.mjs';
import { initState, resetGitignore } from '../core/state.mjs';
import { mergeJsonFile } from '../core/mergeJson.mjs';

export async function initCommand({ repo, profile = 'balanced', installGlobal = true }) {
  const p = repoPaths(repo);
  console.log(chalk.cyan(`• initializing claude-harness in ${p.root}`));

  await ensureRepoStateDirs(repo);
  const { sessionId } = await initState(repo, { profile });
  console.log(chalk.green(`  ✓ state initialized (session ${sessionId})`));

  const projectTemplateDir = path.join(templatesDir, 'project');
  const projectSettingsTemplate = path.join(projectTemplateDir, 'settings.json');
  if (await fs.pathExists(projectSettingsTemplate)) {
    const patch = await fs.readJson(projectSettingsTemplate);
    await mergeJsonFile(p.claudeSettings, patch);
    console.log(chalk.green(`  ✓ merged .claude/settings.json`));
  }

  const claudeMdTemplate = path.join(projectTemplateDir, 'CLAUDE.md');
  if (await fs.pathExists(claudeMdTemplate)) {
    if (!(await fs.pathExists(p.claudeMd))) {
      await fs.copy(claudeMdTemplate, p.claudeMd);
      console.log(chalk.green(`  ✓ wrote .claude/CLAUDE.md`));
    } else {
      console.log(chalk.gray(`  · .claude/CLAUDE.md already exists, leaving untouched`));
    }
  }

  const changed = await resetGitignore(repo);
  if (changed) console.log(chalk.green(`  ✓ added .claude-harness/state/ to .gitignore`));

  if (installGlobal) {
    console.log(
      chalk.gray('\n  next: run `chx install-global` (once per machine) and `chx install-mcp` to register core MCPs.'),
    );
  }

  console.log(chalk.cyan('\n• run `chx kickoff "your task"` to start an orchestration.'));
}
