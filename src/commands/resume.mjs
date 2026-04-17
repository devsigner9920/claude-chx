import fs from 'fs-extra';
import path from 'node:path';
import chalk from 'chalk';
import { execa } from 'execa';
import { repoPaths } from '../core/paths.mjs';
import { loadGraph, summarizeGraph } from '../core/graph.mjs';
import { readActivityTail } from '../core/activity.mjs';
import { resolveClaudeBin, kickoffArgs, runClaudeBackground, DEFAULT_ORCHESTRATOR_TOOLS } from '../core/claudeCli.mjs';
import { profileToPermissionMode, resolveProfile } from '../core/profile.mjs';

const glyph = {
  pending: '○',
  running: '●',
  in_progress: '●',
  complete: '✓',
  completed: '✓',
  failed: '✗',
  paused: '⏸',
};

const color = {
  pending: chalk.gray,
  running: chalk.yellow,
  in_progress: chalk.yellow,
  complete: chalk.green,
  completed: chalk.green,
  failed: chalk.red,
  paused: chalk.magenta,
};

function liveProcess(pid) {
  if (!pid) return false;
  try {
    process.kill(pid, 0);
    return true;
  } catch {
    return false;
  }
}

function renderNode(node, nodes, depth, lines) {
  if (!node) return;
  const pad = '  '.repeat(depth);
  const g = glyph[node.status] || '?';
  const c = color[node.status] || chalk.white;
  const title = (node.title || 'untitled').slice(0, 70);
  const agent = (node.agent || '').padEnd(18);
  lines.push(`${pad}${c(g)} ${chalk.cyan(agent)}${title}${chalk.gray(`  [${node.status}]`)}  ${chalk.gray(node.id)}`);
  for (const childId of node.children || []) renderNode(nodes[childId], nodes, depth + 1, lines);
}

function listPendingOrRunning(graph) {
  const pending = [];
  for (const n of Object.values(graph?.nodes || {})) {
    if (['pending', 'running', 'in_progress', 'paused'].includes(n.status)) pending.push(n);
  }
  return pending;
}

export async function resumeCommand({ repo = process.cwd(), json = false, spawn = false, profile: requestedProfile } = {}) {
  const p = repoPaths(repo);
  if (!(await fs.pathExists(p.harnessDir))) {
    console.log(chalk.yellow('• repo not initialized — run `chx init` first.'));
    process.exitCode = 1;
    return;
  }

  const graph = await loadGraph(repo);
  if (!graph || !graph.root_task_id) {
    console.log(chalk.yellow('• no prior kickoff to resume in this repo.'));
    process.exitCode = 1;
    return;
  }

  const summary = summarizeGraph(graph);
  const pending = listPendingOrRunning(graph);
  const activity = await readActivityTail(repo, { limit: 5 });

  // Load root brief if present.
  const briefPath = path.join(p.briefsDir, 'root.json');
  let brief = null;
  if (await fs.pathExists(briefPath)) {
    try {
      brief = await fs.readJson(briefPath);
    } catch {}
  }

  // Guess whether a background orchestrator is still alive by scanning agent-runs for
  // stashed pid metadata (we appended it to activity.jsonl as orchestrator_spawn).
  let liveOrchestrator = null;
  try {
    const events = await readActivityTail(repo, { limit: 200 });
    for (let i = events.length - 1; i >= 0; i--) {
      const ev = events[i];
      if (ev.type === 'orchestrator_spawn' && ev.payload?.pid) {
        if (liveProcess(ev.payload.pid)) {
          liveOrchestrator = { pid: ev.payload.pid, at: ev.ts };
          break;
        }
      }
    }
  } catch {}

  if (json) {
    console.log(
      JSON.stringify(
        {
          session_id: graph.session_id,
          profile: graph.profile,
          root_task_id: graph.root_task_id,
          summary,
          pending: pending.map((n) => ({ id: n.id, title: n.title, status: n.status, agent: n.agent })),
          brief: brief && { title: brief.title, success_criteria: brief.success_criteria },
          live_orchestrator: liveOrchestrator,
          last_event: activity[activity.length - 1] || null,
        },
        null,
        2,
      ),
    );
    return;
  }

  console.log(chalk.cyan(`session ${graph.session_id}`) + chalk.gray(`  profile=${graph.profile}`));
  if (brief?.title) console.log(chalk.bold(brief.title));
  console.log(
    `root=${chalk.bold(summary.root_status)}  total=${summary.total}  running=${chalk.yellow(summary.running)}  complete=${chalk.green(summary.complete)}  failed=${chalk.red(summary.failed)}  pending=${summary.pending}`,
  );
  if (liveOrchestrator) {
    console.log(chalk.yellow(`  ⚠ background orchestrator still alive — pid ${liveOrchestrator.pid} (since ${liveOrchestrator.at})`));
  } else {
    console.log(chalk.gray('  no live background orchestrator detected.'));
  }

  console.log(chalk.cyan('\ntask tree'));
  const treeLines = [];
  renderNode(graph.nodes[graph.root_task_id], graph.nodes, 0, treeLines);
  for (const l of treeLines) console.log(l);

  if (pending.length) {
    console.log(chalk.cyan(`\npending / running (${pending.length})`));
    for (const n of pending) {
      const c = color[n.status] || chalk.white;
      console.log(`  ${c(glyph[n.status] || '?')} ${chalk.gray(n.id)}  ${(n.title || '').slice(0, 70)}  ${chalk.gray(`[${n.status}]`)}`);
    }
  }

  if (brief?.success_criteria?.length) {
    console.log(chalk.cyan('\nsuccess criteria (from brief)'));
    for (const c of brief.success_criteria) console.log(`  • ${String(c).slice(0, 120)}`);
  }

  if (spawn) {
    if (liveOrchestrator) {
      console.log(chalk.yellow('\n• orchestrator already alive — not spawning a second one. Use `chx monitor` to follow.'));
      return;
    }
    const { profile, auto, signals } = await resolveProfile(requestedProfile || graph.profile);
    const permissionMode = profileToPermissionMode(profile);
    console.log(chalk.cyan(`\n• respawning orchestrator (${profile}${auto ? ' auto' : ''})`));

    const resumePrompt = [
      `# Resume root task (${graph.root_task_id})`,
      `Session: ${graph.session_id}`,
      `Repo: ${repo}`,
      `Profile: ${profile}`,
      ``,
      `You are resuming a previously interrupted orchestration. Read the existing state BEFORE acting:`,
      `- Brief: ${path.relative(repo, briefPath)}`,
      `- Graph: ${path.relative(repo, p.taskGraph)}`,
      `- Activity: ${path.relative(repo, p.activity)}`,
      `- Session summary: ${path.relative(repo, p.sessionSummary)}`,
      ``,
      `Existing pending / running nodes:`,
      ...pending.map((n) => `- ${n.id} [${n.status}] ${n.title}`),
      ``,
      `Runtime rules: do not re-run work that is already recorded as completed. Start by TaskUpdating any "running" nodes that no longer have a live agent back to "pending", then pick them up fresh. Honor the brief's success_criteria. Do not fabricate data. Terminate via TaskUpdate once the verifier confirms all criteria PASS.`,
    ].join('\n');

    const args = kickoffArgs({
      prompt: resumePrompt,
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
    const stamp = Date.now();
    const logFile = path.join(runDir, `resume-${stamp}.jsonl`);
    const stderrFile = path.join(runDir, `resume-${stamp}.stderr.log`);

    const env = {
      CLAUDE_CODE_ENABLE_TASKS: '1',
      CLAUDE_HARNESS_REPO: repo,
      CLAUDE_HARNESS_SESSION: graph.session_id,
      CLAUDE_HARNESS_PROFILE: profile,
    };

    const { pid } = await runClaudeBackground({ cwd: repo, args, env, logFile, stderrFile });
    console.log(chalk.green(`  ✓ resumed pid=${pid}`));
    console.log(chalk.gray(`  log: ${logFile}`));
  } else {
    console.log(chalk.cyan('\n• next:'));
    console.log(chalk.gray('  - interactive: in your Claude session, say "/resume" or paste the pending tree above and continue as orchestrator.'));
    console.log(chalk.gray('  - background : `chx resume --spawn` to respawn a detached orchestrator.'));
    console.log(chalk.gray('  - monitor    : `chx monitor` for the live TUI.'));
  }
}
