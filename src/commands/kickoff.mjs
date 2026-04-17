import fs from 'fs-extra';
import path from 'node:path';
import chalk from 'chalk';
import { nanoid } from 'nanoid';
import { input, confirm } from '@inquirer/prompts';
import { execa } from 'execa';
import { ensureRepoStateDirs, repoPaths } from '../core/paths.mjs';
import { initState } from '../core/state.mjs';
import { appendActivity } from '../core/activity.mjs';
import { upsertNode } from '../core/graph.mjs';
import { resolveProfile, profileToPermissionMode } from '../core/profile.mjs';
import { kickoffArgs, runClaudeBackground, resolveClaudeBin, DEFAULT_ORCHESTRATOR_TOOLS } from '../core/claudeCli.mjs';
import { classifyTask, formatClassification } from '../core/taskClassifier.mjs';
import { monitorCommand } from './monitor.mjs';

const QUESTIONS = [
  {
    key: 'success',
    message: '성공 기준은? (acceptance criteria — 실제 측정 가능한 것, 엔터로 스킵)',
  },
  {
    key: 'must_use',
    message: '반드시 써야 할 기술/데이터/제약? (엔터로 스킵)',
  },
  {
    key: 'must_not',
    message: '절대 하면 안 되는 것은? (엔터로 스킵)',
  },
];

async function interview({ nonInteractive = false } = {}) {
  const answers = { success: '', must_use: '', must_not: '' };
  if (nonInteractive || !process.stdin.isTTY) {
    return answers;
  }
  for (const q of QUESTIONS) {
    try {
      const raw = await input({ message: q.message, default: '' });
      answers[q.key] = (raw || '').trim();
    } catch (err) {
      // Prompt closed (piped stdin, ctrl-c, etc.) — bail out gracefully.
      break;
    }
  }
  return answers;
}

function fallbackBrief({ task, answers, title }) {
  const successCriteria = [];
  if (answers.success) {
    for (const piece of answers.success.split(/[;\n]+/).map((s) => s.trim()).filter(Boolean)) {
      successCriteria.push(piece);
    }
  }
  if (!successCriteria.length) successCriteria.push(task);

  const constraints = [];
  if (answers.must_use) constraints.push(`Must use / respect: ${answers.must_use}`);
  if (answers.must_not) constraints.push(`Must not: ${answers.must_not}`);

  const expert_prompt = [
    `# Task`,
    task,
    ``,
    `## Success criteria`,
    ...successCriteria.map((s) => `- ${s}`),
    constraints.length ? `\n## Constraints\n${constraints.map((c) => `- ${c}`).join('\n')}` : '',
    ``,
    `## Execution rules`,
    `- Decompose into subtasks. For each non-trivial step spawn the appropriate subagent (researcher, implementer, verifier, web-crawler).`,
    `- Trivial bookkeeping may be handled directly.`,
    `- Never fabricate data, results, or external integrations. If real data is missing, delegate to researcher.`,
    `- Keep the .claude-harness/state/ graph and activity log current via TaskCreate/TaskUpdate — hooks mirror them.`,
    `- Do not exit until every success criterion is verified by the verifier subagent with an actual execution check.`,
    `- If a step is blocked, try up to two alternatives before asking the user via SendUserMessage (only if --brief mode is available).`,
  ].filter(Boolean).join('\n');

  return {
    title,
    world_model: {
      subjects: ['user', 'orchestrator', 'subagents (researcher, implementer, verifier)'],
      objects: [task],
      rules: constraints,
      causation: ['task description → decomposition → implementation → verification'],
      goals: successCriteria,
      aesthetics: 'pragmatic — deliver working artifacts that pass real verification',
    },
    expert_prompt,
    success_criteria: successCriteria,
    constraints,
    assumptions: [],
    decomposition: [],
    suggested_first_agents: ['researcher', 'implementer', 'verifier'],
  };
}

async function runBriefArchitect({ repo, task, answers, briefFile, permissionMode }) {
  const bin = await resolveClaudeBin();
  const inputPayload = {
    raw_task: task,
    user_answers: answers,
    output_file: briefFile,
    instructions:
      'Read raw_task + user_answers, produce an expert task brief JSON with keys ' +
      '{title, expert_prompt, success_criteria[], constraints[], assumptions[], suggested_first_agents[]}. ' +
      'Write it to output_file via the Write tool. Do not ask the user any questions. Do not call AskUserQuestion. ' +
      'expert_prompt must be a self-contained prompt the orchestrator can consume directly.',
  };
  const prompt = JSON.stringify(inputPayload);
  const args = [
    '-p', prompt,
    '--agent', 'brief-architect',
    '--permission-mode', permissionMode,
    '--output-format', 'text',
    '--setting-sources', 'user,project,local',
    '--add-dir', repo,
  ];
  const env = {
    CLAUDE_CODE_ENABLE_TASKS: '1',
    CLAUDE_HARNESS_REPO: repo,
  };
  try {
    await execa(bin, args, {
      env: { ...process.env, ...env },
      cwd: repo,
      timeout: 150_000,
      stdio: ['ignore', 'inherit', 'inherit'],
      killSignal: 'SIGKILL',
    });
  } catch (err) {
    // Brief generation failed / timed out — caller will fall back.
    return false;
  }
  return await fs.pathExists(briefFile);
}

export async function kickoffCommand({ task, profile: requestedProfile, tui = true, remote = false, repo = process.cwd(), budget, dryRun = false, yes = false, inline = false, tier: tierOverride = null }) {
  if (!task || !task.trim()) {
    throw new Error('kickoff requires a task description');
  }

  // ─── Task complexity classification ───
  const classification = classifyTask(task);
  const effectiveTier = tierOverride || classification.tier;
  console.log(chalk.cyan(`• complexity: ${formatClassification(classification)}`));
  if (tierOverride && tierOverride !== classification.tier) {
    console.log(chalk.yellow(`  override: ${tierOverride} (classifier suggested ${classification.tier})`));
  }

  // LIGHT tier: skip all orchestration, run vanilla claude -p directly
  if (effectiveTier === 'LIGHT' && !inline) {
    console.log(chalk.cyan('• LIGHT mode — running vanilla claude -p (no orchestration overhead)'));
    const { profile } = await resolveProfile(requestedProfile);
    const permissionMode = profileToPermissionMode(profile);
    const bin = await resolveClaudeBin();
    const args = ['-p', task, '--permission-mode', permissionMode, '--output-format', 'text', '--verbose', '--add-dir', repo];
    if (dryRun) {
      console.log(chalk.gray(`  ${bin} ${args.join(' ')}`));
      return;
    }
    try {
      const result = await execa(bin, args, {
        cwd: repo,
        timeout: 300_000,
        stdio: ['ignore', 'inherit', 'inherit'],
        env: { ...process.env },
      });
    } catch (err) {
      console.error(chalk.red(`  vanilla exited with code ${err.exitCode || -1}`));
    }
    return;
  }
  const p = repoPaths(repo);
  if (!(await fs.pathExists(p.harnessDir))) {
    console.log(chalk.yellow('• repo not initialized — running init first'));
    const { initCommand } = await import('./init.mjs');
    await initCommand({ repo, profile: 'balanced' });
  }

  const { profile, auto, signals } = await resolveProfile(requestedProfile);
  const permissionMode = profileToPermissionMode(profile);
  console.log(
    chalk.cyan(`• profile = ${profile} (${auto ? 'auto' : 'requested'})`) +
      (signals?.length ? chalk.gray(` [${signals.join(', ')}]`) : ''),
  );

  const interactive = process.stdin.isTTY && !yes;
  if (interactive) {
    console.log(chalk.cyan('• brief interview (max 3 questions, empty = skip)'));
  } else {
    console.log(chalk.cyan('• non-interactive mode — skipping interview'));
  }
  const answers = await interview({ nonInteractive: !interactive });

  await ensureRepoStateDirs(repo);
  const { sessionId } = await initState(repo, { profile });
  if (budget) {
    const { setBudget } = await import('../core/budget.mjs');
    await setBudget(repo, budget);
  }
  const briefDir = p.briefsDir;
  await fs.ensureDir(briefDir);
  const briefFile = path.join(briefDir, 'root.json');

  console.log(chalk.cyan('• synthesizing expert brief via brief-architect'));
  const ok = await runBriefArchitect({ repo, task, answers, briefFile, permissionMode });

  let brief;
  if (ok) {
    try {
      brief = await fs.readJson(briefFile);
    } catch {
      brief = null;
    }
  }
  if (!brief) {
    console.log(chalk.yellow('  · brief-architect unavailable → using local fallback synthesis'));
    brief = fallbackBrief({ task, answers, title: task.slice(0, 80) });
    await fs.writeJson(briefFile, brief, { spaces: 2 });
  } else {
    console.log(chalk.green('  ✓ expert brief written'));
  }

  const rootTaskId = `task_${nanoid(8)}`;
  await upsertNode(repo, {
    id: rootTaskId,
    parent_id: null,
    title: brief.title || task.slice(0, 80),
    expert_prompt_path: path.relative(repo, briefFile),
    agent: 'orchestrator',
    status: 'running',
    started_at: new Date().toISOString(),
  });
  await appendActivity(repo, {
    type: 'task_created',
    task_id: rootTaskId,
    agent: 'orchestrator',
    payload: { title: brief.title, session: sessionId },
  });

  const tierLabel = effectiveTier;
  const tierRules = tierLabel === 'MEDIUM'
    ? [
        `Execution tier: MEDIUM — handle everything DIRECTLY in this session.`,
        `- Do NOT spawn subagents via chx run-agent or Task tool. You are a single powerful session.`,
        `- Do use TaskCreate/TaskUpdate for state tracking (hooks mirror them).`,
        `- Implement, test, and verify all in one pass. Run the checks yourself via Bash.`,
        `- If a test fails, fix it and re-run. Max 2 fix cycles, then report the blocker.`,
      ]
    : [
        `Execution tier: FULL — use the complete orchestration pipeline.`,
        `- Use TaskCreate/TaskUpdate actively so the hook mirror keeps .claude-harness/state/ task-graph.json current.`,
        `- For non-trivial work, dispatch subagents via \`chx run-agent\` (Bash tool) for model-routed execution.`,
        `- Never call AskUserQuestion from inside a subagent. If genuinely blocked, record the blocker in state and halt rather than fabricating data.`,
        `- Verification: run the real success criteria checks via the verifier subagent (chx run-agent verifier). Do not self-declare success.`,
        `- Do not stop until the root task's success criteria are satisfied, or a hard blocker is documented.`,
      ];

  const orchestratorPrompt = [
    `# Root task (${rootTaskId})`,
    `Session: ${sessionId}`,
    `Repo: ${repo}`,
    `Profile: ${profile}`,
    ``,
    `Expert brief follows. Honor it as the source of truth.`,
    ``,
    '```json',
    JSON.stringify(brief, null, 2),
    '```',
    ``,
    `Runtime rules:`,
    ...tierRules,
  ].join('\n');

  const args = kickoffArgs({
    prompt: orchestratorPrompt,
    agent: 'orchestrator',
    permissionMode,
    outputFormat: 'stream-json',
    includeHookEvents: true,
    verbose: true,
    addDirs: [repo],
    extraAllowedTools: DEFAULT_ORCHESTRATOR_TOOLS,
  });

  const runDir = path.join(p.agentRunsDir, 'root');
  await fs.ensureDir(runDir);
  const logFile = path.join(runDir, `${sessionId}.jsonl`);
  const stderrFile = path.join(runDir, `${sessionId}.stderr.log`);

  const env = {
    CLAUDE_CODE_ENABLE_TASKS: '1',
    CLAUDE_HARNESS_REPO: repo,
    CLAUDE_HARNESS_SESSION: sessionId,
    CLAUDE_HARNESS_PROFILE: profile,
  };

  if (dryRun) {
    console.log(chalk.cyan('\n• dry-run — would execute:'));
    const bin = await resolveClaudeBin();
    console.log(chalk.gray(`  env ${Object.entries(env).map(([k, v]) => `${k}=${v}`).join(' ')} \\`));
    console.log(chalk.gray(`  ${bin} ${args.map((a) => (a.includes(' ') ? JSON.stringify(a) : a)).join(' ')}`));
    return;
  }

  if (inline) {
    console.log(chalk.cyan('\n• inline mode — brief + root task ready. No background spawn.'));
    console.log(chalk.gray(`  brief       : ${path.relative(repo, briefFile)}`));
    console.log(chalk.gray(`  root_task_id: ${rootTaskId}`));
    console.log(chalk.gray(`  state       : ${path.relative(repo, p.stateDir)}`));
    console.log('');
    console.log(chalk.cyan('• hand-off payload (feed this into your interactive Claude session):'));
    console.log(orchestratorPrompt);
    return;
  }

  if (remote) {
    console.log(chalk.yellow('• --remote requested — local runtime will still spawn; remote orchestration is advisory.'));
  }

  console.log(chalk.cyan('• launching orchestrator (background)'));
  const { pid } = await runClaudeBackground({ cwd: repo, args, env, logFile, stderrFile });
  await appendActivity(repo, { type: 'orchestrator_spawn', task_id: rootTaskId, agent: 'orchestrator', payload: { pid, logFile } });
  console.log(chalk.green(`  ✓ orchestrator pid=${pid}`));
  console.log(chalk.gray(`  log  : ${logFile}`));
  console.log(chalk.gray(`  state: ${p.stateDir}`));

  if (tui) {
    console.log(chalk.cyan('\n• opening monitor (q to quit)'));
    await monitorCommand({ repo });
  } else {
    console.log(chalk.gray('\n  run `chx monitor` for the live TUI, or `chx status` for a snapshot.'));
  }
}
