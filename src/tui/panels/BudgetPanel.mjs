import React from 'react';
import { Box, Text } from 'ink';

export default function BudgetPanel({ graph }) {
  const b = graph?.budget || { spent_usd: 0, max_usd: null };
  const ratio = b.max_usd ? Math.min(1, (b.spent_usd || 0) / b.max_usd) : 0;
  const barLen = 24;
  const filled = Math.round(ratio * barLen);
  const bar = '█'.repeat(filled) + '░'.repeat(barLen - filled);
  return React.createElement(
    Box,
    { flexDirection: 'column', marginTop: 1 },
    React.createElement(Text, { bold: true }, 'budget'),
    React.createElement(
      Text,
      null,
      '  ',
      b.max_usd
        ? React.createElement(
            React.Fragment,
            null,
            React.createElement(Text, { color: ratio > 0.9 ? 'red' : ratio > 0.7 ? 'yellow' : 'green' }, bar),
            React.createElement(Text, null, `  $${(b.spent_usd || 0).toFixed(4)} / $${b.max_usd.toFixed(2)}`),
          )
        : React.createElement(Text, { color: 'gray' }, `$${(b.spent_usd || 0).toFixed(4)} (uncapped)`),
    ),
  );
}
