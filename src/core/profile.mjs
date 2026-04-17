import fs from 'fs-extra';
import os from 'node:os';

const CONTAINER_MARKERS = [
  '/.dockerenv',
  '/run/.containerenv',
];

export async function detectIsolation() {
  const signals = [];
  for (const marker of CONTAINER_MARKERS) {
    if (await fs.pathExists(marker)) signals.push(`marker:${marker}`);
  }
  if (process.env.REMOTE_CONTAINERS || process.env.CODESPACES) signals.push('devcontainer/codespaces env');
  if (process.env.CI) signals.push('CI env');
  if (process.env.CLAUDE_HARNESS_ASSUME_ISOLATED === '1') signals.push('explicit CLAUDE_HARNESS_ASSUME_ISOLATED=1');
  return { isolated: signals.length > 0, signals };
}

export function profileToPermissionMode(profile) {
  switch (profile) {
    case 'frontier':
      return 'bypassPermissions';
    case 'reviewed':
      return 'acceptEdits';
    case 'balanced':
    default:
      return 'auto';
  }
}

export async function resolveProfile(requested) {
  if (requested === 'frontier' || requested === 'balanced' || requested === 'reviewed') {
    return { profile: requested, auto: false };
  }
  const { isolated, signals } = await detectIsolation();
  if (isolated) return { profile: 'frontier', auto: true, signals };
  return { profile: 'balanced', auto: true, signals };
}

export function hostInfo() {
  return {
    platform: process.platform,
    arch: process.arch,
    node: process.version,
    user: os.userInfo().username,
    hostname: os.hostname(),
  };
}
