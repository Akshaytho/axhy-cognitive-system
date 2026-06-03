#!/usr/bin/env node
// [ORCHESTRATOR_EXCEPTION] I am the sub-agent for this trial slice; parent dispatched with full brief.

/**
 * Reflex 1: Compact-aware read-cache — RECORDER
 *
 * Records a Read event with full identity fingerprint:
 *   { path, mtime_ns, size_bytes, content_sha256, read_at_iso, session_id }
 *
 * Designed to be called from a PostToolUse:Read hook (parallel to the
 * existing read-tracker.mjs — does NOT replace it during trial).
 *
 * Trial state file (kept separate from prod /tmp/axhy-*-read-state.json):
 *   _trial/change-5-compact-aware-readcache/state/read-state.json
 *
 * Atomicity: temp-file + rename to survive concurrent writes.
 */

import { readFileSync, writeFileSync, renameSync, existsSync, statSync, mkdirSync } from 'node:fs';
import { createHash, randomBytes } from 'node:crypto';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const __dirname = dirname(fileURLToPath(import.meta.url));
const DEFAULT_STATE_PATH = resolve(__dirname, '..', 'state', 'read-state.json');

/** Compute deterministic fingerprint of a file. */
export function fingerprintFile(filePath) {
  const st = statSync(filePath);
  const content = readFileSync(filePath);
  const sha = createHash('sha256').update(content).digest('hex');
  return {
    mtime_ns: BigInt(Math.round(st.mtimeMs * 1e6)).toString(),
    size_bytes: st.size,
    content_sha256: sha,
  };
}

/** Safe-load state. Returns {} on any failure (fail-closed at the validate layer). */
function loadState(statePath) {
  if (!existsSync(statePath)) return { reads: {}, meta: {} };
  try {
    const parsed = JSON.parse(readFileSync(statePath, 'utf-8'));
    if (!parsed || typeof parsed !== 'object') return { reads: {}, meta: {} };
    if (!parsed.reads) parsed.reads = {};
    if (!parsed.meta) parsed.meta = {};
    return parsed;
  } catch {
    return { reads: {}, meta: {} };
  }
}

/** Atomic write — temp file + rename. */
function saveState(statePath, state) {
  mkdirSync(dirname(statePath), { recursive: true });
  const tmp = `${statePath}.${process.pid}.${randomBytes(4).toString('hex')}.tmp`;
  writeFileSync(tmp, JSON.stringify(state, null, 2));
  renameSync(tmp, statePath);
}

/**
 * Record a read. Returns the record stored.
 * Throws if the file doesn't exist (caller should not be recording phantom reads).
 *
 * Concurrent-safe at the rename layer (POSIX rename is atomic) — but
 * last-writer-wins on the in-memory merge. For the trial this is fine
 * because the harness serializes hook invocations per tool call. In a
 * truly parallel scenario the last write wins on collision.
 */
export function recordRead({ filePath, sessionId, statePath = DEFAULT_STATE_PATH, now = Date.now() }) {
  if (!existsSync(filePath)) {
    throw new Error(`recordRead: file does not exist: ${filePath}`);
  }
  const fp = fingerprintFile(filePath);
  const state = loadState(statePath);
  state.reads[filePath] = {
    path: filePath,
    mtime_ns: fp.mtime_ns,
    size_bytes: fp.size_bytes,
    content_sha256: fp.content_sha256,
    read_at_iso: new Date(now).toISOString(),
    read_at_ms: now,
    session_id: sessionId || 'unknown',
  };
  saveState(statePath, state);
  return state.reads[filePath];
}

/** CLI / hook entry point — reads JSON from stdin (Claude Code PostToolUse format). */
async function main() {
  let input;
  try {
    const chunks = [];
    for await (const chunk of process.stdin) chunks.push(chunk);
    input = JSON.parse(Buffer.concat(chunks).toString());
  } catch {
    process.exit(0);
    return;
  }

  const toolName = input.tool_name || '';
  if (toolName !== 'Read') { process.exit(0); return; }

  const filePath = (input.tool_input && (input.tool_input.file_path || input.tool_input.filePath)) || '';
  if (!filePath || !existsSync(filePath)) { process.exit(0); return; }

  try {
    recordRead({ filePath, sessionId: input.session_id || process.env.AXHY_SESSION_ID || 'unknown' });
  } catch {
    // never crash a Read
  }
  process.exit(0);
}

const isMainModule = import.meta.url === `file://${process.argv[1]}`;
if (isMainModule) main().catch(() => process.exit(0));
