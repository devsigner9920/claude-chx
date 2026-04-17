import React from 'react';
import { Box, Text, useApp, useInput } from 'ink';
import { useWatchedJson, useWatchedJsonl } from './hooks/useWatcher.mjs';
import GraphPanel from './panels/GraphPanel.mjs';
import AgentsPanel from './panels/AgentsPanel.mjs';
import ActivityPanel from './panels/ActivityPanel.mjs';
import BudgetPanel from './panels/BudgetPanel.mjs';

export default function App({ repo, taskGraph, activity, status }) {
  const graph = useWatchedJson(taskGraph, null);
  const statusFile = useWatchedJson(status, null);
  const events = useWatchedJsonl(activity, { limit: 120 });

  const { exit } = useApp();
  const [filterRunning, setFilterRunning] = React.useState(false);
  const [, forceRerender] = React.useState(0);

  useInput((input) => {
    if (input === 'q') exit();
    if (input === 'r') forceRerender((n) => n + 1);
    if (input === 'f') setFilterRunning((v) => !v);
  });

  const header = React.createElement(
    Box,
    { flexDirection: 'row', justifyContent: 'space-between' },
    React.createElement(
      Text,
      null,
      React.createElement(Text, { color: 'cyan', bold: true }, 'claude-harness'),
      React.createElement(Text, { color: 'gray' }, `  ${repo}`),
    ),
    React.createElement(
      Text,
      { color: 'gray' },
      `session ${graph?.session_id || '-'}  profile ${graph?.profile || '-'}`,
    ),
  );

  const footer = React.createElement(
    Text,
    { color: 'gray' },
    `  [q] quit   [r] refresh   [f] ${filterRunning ? 'show all' : 'running only'}`,
  );

  return React.createElement(
    Box,
    { flexDirection: 'column', padding: 1 },
    header,
    React.createElement(Box, { marginTop: 1 }, React.createElement(GraphPanel, { graph, filterRunning })),
    React.createElement(AgentsPanel, { status: statusFile }),
    React.createElement(BudgetPanel, { graph }),
    React.createElement(ActivityPanel, { events }),
    React.createElement(Box, { marginTop: 1 }, footer),
  );
}
