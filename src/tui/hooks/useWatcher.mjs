import React from 'react';
import fs from 'fs-extra';
import chokidar from 'chokidar';

export function useWatchedJson(file, fallback = null) {
  const [value, setValue] = React.useState(fallback);

  React.useEffect(() => {
    let cancelled = false;
    let watcher;
    const load = async () => {
      try {
        if (await fs.pathExists(file)) {
          const json = await fs.readJson(file);
          if (!cancelled) setValue(json);
        } else if (!cancelled) {
          setValue(fallback);
        }
      } catch {
        if (!cancelled) setValue(fallback);
      }
    };
    load();
    watcher = chokidar.watch(file, { ignoreInitial: true, awaitWriteFinish: { stabilityThreshold: 120 } });
    watcher.on('add', load).on('change', load).on('unlink', () => !cancelled && setValue(fallback));
    return () => {
      cancelled = true;
      watcher?.close();
    };
  }, [file]);

  return value;
}

export function useWatchedJsonl(file, { limit = 80 } = {}) {
  const [lines, setLines] = React.useState([]);
  React.useEffect(() => {
    let cancelled = false;
    let watcher;
    const load = async () => {
      try {
        if (!(await fs.pathExists(file))) {
          if (!cancelled) setLines([]);
          return;
        }
        const raw = await fs.readFile(file, 'utf8');
        const all = raw.split(/\r?\n/).filter(Boolean).slice(-limit);
        const parsed = all.map((l) => {
          try {
            return JSON.parse(l);
          } catch {
            return { ts: null, type: 'parse_error', payload: { raw: l } };
          }
        });
        if (!cancelled) setLines(parsed);
      } catch {
        if (!cancelled) setLines([]);
      }
    };
    load();
    watcher = chokidar.watch(file, { ignoreInitial: true, awaitWriteFinish: { stabilityThreshold: 120 } });
    watcher.on('add', load).on('change', load);
    return () => {
      cancelled = true;
      watcher?.close();
    };
  }, [file, limit]);
  return lines;
}
