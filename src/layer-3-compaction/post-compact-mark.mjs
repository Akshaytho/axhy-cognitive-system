#!/usr/bin/env node
// [ORCHESTRATOR_EXCEPTION] I am the sub-agent for this trial slice; parent dispatched with full brief.

/**
 * Reflex 1: Compact-aware read-cache — POST-COMPACT MARKER
 *
 * Wraps the existing post-compaction behavior with one critical difference:
 *   the read-state file is NOT cleared, NOT touched, NOT invalidated.
 *
 * Instead, a compaction marker is written into the read-state as metadata:
 *   { last_compact_at_ms, last_compact_at_iso, compactions_count }
 *
 * The validator (read-cache-validate.mjs) does NOT consult this marker —
 * fingerprint match is sufficient. The marker exists for diagnostics +
 * future heuristics (e.g., "this file was last read 4 compactions ago,
 * maybe re-prime").
 *
 * Production wiring path (see docs/integration-glue.md): this would be
 * called from src/layer-3-compaction/post-compaction.mjs AFTER the
 * re-grounding output is emitted, REPLACING the current write to
 * /tmp/axhy-*-compact-state.json that triggers wasFileReadRecently to
 * fail every post-compact edit.
 */

import { readFileSync, writeFileSync, renameSync, existsSync, mkdirSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { randomBytes } from 'node:crypto';
import { fileURLToPath } from 'node:url';

const __dirname = dirname(fileURLToPath(import.meta.url));
const DEFAULT_STATE_PATH = resolve(__dirname, '..', 'state', 'read-state.json');

function loadState(statePath) {
  if (!existsSync(statePath)) return { reads: {}, meta: {} };
  try {
    const parsed = JSON.parse(readFileSync(statePath, 'utf-8'));
    if (!parsed || typeof parsed !== 'object') return { reads: {}, meta: {} };
    if (!parsed.reads) parsed.reads = {};
    if (!parsed.meta) parsed.meta = {};
    return parsed;
  } catch {
    // Preserve nothing recoverable from corrupt state; re-init.
    return { reads: {}, meta: {} };
  }
}

function saveState(statePath, state) {
  mkdirSync(dirname(statePath), { recursive: true });
  const tmp = `${statePath}.${process.pid}.${randomBytes(4).toString('hex')}.tmp`;
  writeFileSync(tmp, JSON.stringify(state, null, 2));
  renameSync(tmp, statePath);
}

/**
 * Mark that a compaction occurred. Preserves all existing read records.
 * @returns {{ last_compact_at_ms: number, compactions_count: number, reads_preserved: number }}
 */
export function markCompaction({ statePath = DEFAULT_STATE_PATH, now = Date.now() } = {}) {
  const state = loadState(statePath);
  const prev = state.meta.compactions_count || 0;
  state.meta.last_compact_at_ms = now;
  state.meta.last_compact_at_iso = new Date(now).toISOString();
  state.meta.compactions_count = prev + 1;
  const readsPreserved = Object.keys(state.reads).length;
  saveState(statePath, state);
  return {
    last_compact_at_ms: now,
    compactions_count: state.meta.compactions_count,
    reads_preserved: readsPreserved,
  };
}

/** CLI / hook entry point — drains stdin (compaction event), marks state. */
async function main() {
  try {
    const chunks = [];
    for await (const chunk of process.stdin) chunks.push(chunk);
    // input ignored — we just need to fire the marker
  } catch {
    // ignore stdin errors
  }

  try {
    const result = markCompaction({});
    process.stdout.write(JSON.stringify(result) + '\n');
  } catch (err) {
    process.stderr.write(`post-compact-mark error: ${err.message}\n`);
  }
  process.exit(0);
}

const isMainModule = import.meta.url === `file://${process.argv[1]}`;
if (isMainModule) main().catch(() => process.exit(0));
