import React from 'react';
import { Box, Text } from 'ink';

const statusGlyph = {
  pending: '○',
  running: '●',
  in_progress: '●',
  complete: '✓',
  completed: '✓',
  failed: '✗',
  paused: '⏸',
};

const statusColor = {
  pending: 'gray',
  running: 'yellow',
  in_progress: 'yellow',
  complete: 'green',
  completed: 'green',
  failed: 'red',
  paused: 'magenta',
};

function renderNode(node, nodes, depth, filterRunning) {
  if (!node) return null;
  if (filterRunning && !(node.status === 'running' || node.status === 'in_progress')) {
    const hasRunningChild = (node.children || []).some((id) => {
      const child = nodes[id];
      return child && (child.status === 'running' || child.status === 'in_progress');
    });
    if (!hasRunningChild) return null;
  }
  const pad = '  '.repeat(depth);
  const g = statusGlyph[node.status] || '?';
  const c = statusColor[node.status] || 'white';
  return React.createElement(
    Box,
    { key: node.id, flexDirection: 'column' },
    React.createElement(
      Text,
      null,
      pad,
      React.createElement(Text, { color: c }, g + ' '),
      React.createElement(Text, { color: 'cyan' }, (node.agent || 'root').padEnd(18)),
      React.createElement(Text, null, (node.title || 'untitled').slice(0, 60)),
    ),
    ...(node.children || [])
      .map((childId) => renderNode(nodes[childId], nodes, depth + 1, filterRunning))
      .filter(Boolean),
  );
}

export default function GraphPanel({ graph, filterRunning }) {
  if (!graph || !graph.nodes || !graph.root_task_id) {
    return React.createElement(
      Box,
      { flexDirection: 'column' },
      React.createElement(Text, { color: 'gray' }, 'no graph yet — run `chx kickoff "<task>"`'),
    );
  }
  const root = graph.nodes[graph.root_task_id];
  return React.createElement(
    Box,
    { flexDirection: 'column' },
    React.createElement(Text, { bold: true }, 'task graph'),
    renderNode(root, graph.nodes, 0, filterRunning) ||
      React.createElement(Text, { color: 'gray' }, '(no running nodes)'),
  );
}
