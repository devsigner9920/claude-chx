#!/usr/bin/env bash
# Shared helpers for claude-harness hooks. Sourced by every hook script.
# Hooks receive an event JSON on stdin and may emit JSON on stdout that Claude
# Code reads back. We use jq when available and fall back to python3.

set -euo pipefail

_chx_repo() {
  if [ -n "${CLAUDE_HARNESS_REPO:-}" ]; then
    printf '%s' "$CLAUDE_HARNESS_REPO"
    return
  fi
  if [ -n "${CLAUDE_PROJECT_DIR:-}" ] && [ -d "$CLAUDE_PROJECT_DIR/.claude-harness" ]; then
    printf '%s' "$CLAUDE_PROJECT_DIR"
    return
  fi
  # Walk up from cwd looking for a .claude-harness directory.
  local dir
  dir="$(pwd)"
  while [ "$dir" != "/" ]; do
    if [ -d "$dir/.claude-harness" ]; then
      printf '%s' "$dir"
      return
    fi
    dir="$(dirname "$dir")"
  done
  printf ''
}

_chx_state_dir() {
  local repo
  repo="$(_chx_repo)"
  if [ -z "$repo" ]; then
    return 0
  fi
  printf '%s/.claude-harness/state' "$repo"
}

_chx_now() { date -u +%Y-%m-%dT%H:%M:%SZ; }

_chx_append_activity() {
  # $1: event type, $2: JSON payload (optional)
  local state type payload line
  state="$(_chx_state_dir)"
  [ -z "$state" ] && return 0
  mkdir -p "$state"
  type="$1"
  if [ -z "${2:-}" ]; then
    payload='{}'
  else
    payload="$2"
  fi
  line=$(printf '{"ts":"%s","type":"%s","payload":%s}' "$(_chx_now)" "$type" "$payload")
  # Append atomically; writes < PIPE_BUF are atomic for O_APPEND on POSIX.
  printf '%s\n' "$line" >> "$state/activity.jsonl"
}

# Run a command while holding an exclusive lock on $state_dir/.lock — used by
# hooks that rewrite task-graph.json so concurrent PostToolUse calls don't
# clobber one another.
_chx_with_graph_lock() {
  local state lockfile
  state="$(_chx_state_dir)"
  [ -z "$state" ] && { "$@"; return; }
  mkdir -p "$state"
  lockfile="$state/.graph.lock"
  if command -v flock >/dev/null 2>&1; then
    exec 9>"$lockfile"
    flock 9
    "$@"
    local rc=$?
    exec 9>&-
    return $rc
  fi
  # Fallback: best-effort mkdir lock with a short retry loop.
  local tries=0
  while ! mkdir "$lockfile.d" 2>/dev/null; do
    tries=$((tries + 1))
    if [ $tries -gt 50 ]; then
      "$@"
      return
    fi
    sleep 0.02 2>/dev/null || sleep 1
  done
  "$@"
  local rc=$?
  rmdir "$lockfile.d" 2>/dev/null || true
  return $rc
}

_chx_has_jq() { command -v jq >/dev/null 2>&1; }
_chx_has_python() { command -v python3 >/dev/null 2>&1; }

_chx_read_stdin() {
  # Read the event payload safely.
  if [ -t 0 ]; then
    printf ''
    return
  fi
  cat
}
