import React from 'react';
import { Box, Text } from 'ink';

export default function AgentsPanel({ status }) {
  const active = status?.active_agents || [];
  return React.createElement(
    Box,
    { flexDirection: 'column', marginTop: 1 },
    React.createElement(Text, { bold: true }, 'active agents'),
    active.length === 0
      ? React.createElement(Text, { color: 'gray' }, '  (idle)')
      : React.createElement(
          Box,
          { flexDirection: 'column' },
          ...active.map((a, i) =>
            React.createElement(
              Text,
              { key: `${a.agent}-${i}` },
              '  ',
              React.createElement(Text, { color: 'cyan' }, (a.agent || 'unknown').padEnd(18)),
              React.createElement(Text, { color: 'gray' }, a.started_at || ''),
              '  ',
              (a.description || '').slice(0, 60),
            ),
          ),
        ),
  );
}
