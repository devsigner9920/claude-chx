import fs from 'fs-extra';
import path from 'node:path';
import chalk from 'chalk';
import { execa } from 'execa';
import { repoPaths } from '../core/paths.mjs';
import { resolveClaudeBin } from '../core/claudeCli.mjs';
import { routeAgent, loadRegistry } from '../core/modelRouter.mjs';
import { appendActivity } from '../core/activity.mjs';

export async function runAgentCommand({
  agent,
  prompt,
  model: modelOverride = null,
  complexity = 'high',
  strategy = 'balanced',
  providers = ['anthropic'],
  repo = process.cwd(),
  json = false,
  dryRun = false,
} = {}) {
  if (!agent || !prompt) {
    console.error('Usage: chx run-agent <agent-name> "<prompt>" [--model <model>] [--complexity low|high] [--strategy quality|balanced|budget]');
    process.exitCode = 1;
    return;
  }

  const p = repoPaths(repo);
  let selectedModel = modelOverride;
  let routeReason = 'manual override';

  if (!selectedModel) {
    // Auto-route based on registry
    const reg = await loadRegistry();
    if (reg) {
      const pick = await routeAgent(agent, { complexity, strategy, providers });
      if (pick) {
        // For claude CLI, we can only use anthropic models
        if (pick.provider === 'anthropic') {
          // Map model_id to CLI alias
          if (pick.model_id.includes('opus-4-7')) selectedModel = 'opus';
          else if (pick.model_id.includes('opus-4-6')) selectedModel = 'opus';
          else if (pick.model_id.includes('sonnet')) selectedModel = 'sonnet';
          else if (pick.model_id.includes('haiku')) selectedModel = 'haiku';
          else selectedModel = pick.model_id;
        } else {
          // Non-anthropic model selected — for now fall back to best anthropic
          const anthropicPick = await routeAgent(agent, { complexity, strategy, providers: ['anthropic'] });
          if (anthropicPick) {
            if (anthropicPick.model_id.includes('opus')) selectedModel = 'opus';
            else if (anthropicPick.model_id.includes('sonnet')) selectedModel = 'sonnet';
            else if (anthropicPick.model_id.includes('haiku')) selectedModel = 'haiku';
            routeReason = `best-anthropic fallback (preferred: ${pick.display_name} from ${pick.provider}) — ${anthropicPick.reason}`;
          }
        }
        if (!routeReason.startsWith('best-anthropic')) {
          routeReason = pick.reason;
        }
      }
    }

    if (!selectedModel) {
      // No registry — use sensible defaults
      const defaults = {
        orchestrator: 'opus',
        'brief-architect': 'sonnet',
        'next-task-architect': 'sonnet',
        researcher: complexity === 'low' ? 'haiku' : 'sonnet',
        'web-crawler': 'haiku',
        implementer: complexity === 'low' ? 'sonnet' : 'opus',
        verifier: 'opus',
      };
      selectedModel = defaults[agent] || 'sonnet';
      routeReason = 'hardcoded default (no registry — run `chx model-sync`)';
    }
  }

  if (!json) {
    console.log(chalk.cyan(`• run-agent: ${agent} → ${selectedModel}`));
    console.log(chalk.gray(`  route: ${routeReason}`));
  }

  if (dryRun) {
    const result = { agent, model: selectedModel, complexity, strategy, route_reason: routeReason, prompt_length: prompt.length };
    if (json) console.log(JSON.stringify(result, null, 2));
    else console.log(chalk.gray(`  dry-run: would execute claude -p --agent ${agent} --model ${selectedModel}`));
    return;
  }

  const bin = await resolveClaudeBin();
  const args = [
    '-p', prompt,
    '--agent', agent,
    '--model', selectedModel,
    '--permission-mode', 'auto',
    '--output-format', 'text',
    '--allowed-tools', 'Read Write Edit Bash Glob Grep Task TaskCreate TaskUpdate TaskList TaskGet WebFetch WebSearch LSP ListMcpResourcesTool ReadMcpResourceTool',
    '--add-dir', repo,
  ];

  const env = {
    ...process.env,
    CLAUDE_CODE_ENABLE_TASKS: '1',
    CLAUDE_HARNESS_REPO: repo,
  };

  await appendActivity(repo, {
    type: 'run_agent',
    agent,
    payload: { model: selectedModel, complexity, strategy, route_reason: routeReason },
  });

  try {
    const result = await execa(bin, args, {
      cwd: repo,
      timeout: 600_000,
      stdio: ['ignore', 'pipe', 'pipe'],
      env,
    });

    const output = result.stdout || '';
    if (json) {
      console.log(JSON.stringify({
        agent,
        model: selectedModel,
        route_reason: routeReason,
        exit_code: 0,
        output: output.slice(-8000),
      }, null, 2));
    } else {
      console.log(output);
    }
  } catch (err) {
    const stderr = err.stderr || '';
    const stdout = err.stdout || '';
    if (json) {
      console.log(JSON.stringify({
        agent,
        model: selectedModel,
        route_reason: routeReason,
        exit_code: err.exitCode ?? -1,
        output: stdout.slice(-4000),
        error: stderr.slice(-2000),
      }, null, 2));
    } else {
      console.error(chalk.red(`  ✗ agent ${agent} failed (exit ${err.exitCode})`));
      if (stderr) console.error(chalk.gray(stderr.slice(-500)));
      console.log(stdout.slice(-2000));
    }
    process.exitCode = 1;
  }
}
