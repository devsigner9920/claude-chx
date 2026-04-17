import fs from 'fs-extra';

export function deepMerge(target, patch) {
  if (Array.isArray(patch)) {
    if (!Array.isArray(target)) return [...patch];
    const merged = [...target];
    for (const item of patch) {
      if (merged.some((existing) => JSON.stringify(existing) === JSON.stringify(item))) continue;
      merged.push(item);
    }
    return merged;
  }
  if (patch && typeof patch === 'object') {
    const out = { ...(target && typeof target === 'object' ? target : {}) };
    for (const [key, value] of Object.entries(patch)) {
      out[key] = deepMerge(out[key], value);
    }
    return out;
  }
  return patch;
}

export async function readJson(file, fallback = {}) {
  if (!(await fs.pathExists(file))) return fallback;
  try {
    return await fs.readJson(file);
  } catch {
    return fallback;
  }
}

export async function mergeJsonFile(file, patch) {
  const existing = await readJson(file, {});
  if (await fs.pathExists(file)) {
    try {
      await fs.copy(file, `${file}.bak`, { overwrite: true });
    } catch {}
  }
  const merged = deepMerge(existing, patch);
  await fs.ensureDir(file.replace(/\/[^/]*$/, ''));
  await fs.writeJson(file, merged, { spaces: 2 });
  return merged;
}
