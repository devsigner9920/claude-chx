import { createRequire } from 'node:module';
import path from 'node:path';
import { repoPaths } from '../core/paths.mjs';

export async function monitorCommand({ repo = process.cwd() } = {}) {
  const p = repoPaths(repo);
  const { render } = await import('ink');
  const React = (await import('react')).default;
  const { default: App } = await import('../tui/App.mjs');

  const { waitUntilExit } = render(
    React.createElement(App, {
      repo: p.root,
      taskGraph: p.taskGraph,
      activity: p.activity,
      status: p.status,
    }),
  );
  await waitUntilExit();
}
