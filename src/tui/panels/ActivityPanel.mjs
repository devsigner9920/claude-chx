import React from 'react';
import { Box, Text } from 'ink';

function colorFor(type) {
  if (type?.startsWith('task_created')) return 'cyan';
  if (type?.startsWith('task_updated') || type?.startsWith('task_completed')) return 'green';
  if (type?.startsWith('subagent_start')) return 'yellow';
  if (type?.startsWith('subagent_stop')) return 'magenta';
  if (type?.includes('deny') || type?.includes('denied') || type?.includes('fail')) return 'red';
  return 'white';
}

export default function ActivityPanel({ events }) {
  const tail = (events || []).slice(-12);
  return React.createElement(
    Box,
    { flexDirection: 'column', marginTop: 1 },
    React.createElement(Text, { bold: true }, 'activity'),
    tail.length === 0
      ? React.createElement(Text, { color: 'gray' }, '  (no events yet)')
      : React.createElement(
          Box,
          { flexDirection: 'column' },
          ...tail.map((ev, i) =>
            React.createElement(
              Text,
              { key: i },
              '  ',
              React.createElement(Text, { color: 'gray' }, (ev.ts || '').slice(11, 19).padEnd(9)),
              React.createElement(Text, { color: colorFor(ev.type) }, (ev.type || '?').padEnd(18)),
              React.createElement(
                Text,
                null,
                ev.payload ? JSON.stringify(ev.payload).slice(0, 60) : '',
              ),
            ),
          ),
        ),
  );
}
