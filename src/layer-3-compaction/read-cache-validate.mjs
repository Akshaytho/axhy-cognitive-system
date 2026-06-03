#!/usr/bin/env node
// [ORCHESTRATOR_EXCEPTION] I am the sub-agent for this trial slice; parent dispatched with full brief.

/**
 * Reflex 1: Compact-aware read-cache — VALIDATOR
 *
 * Returns { stillValid: bool, reason: string, recordedAt: iso|null }.
 *
 * stillValid === true ONLY when:
 *   - The file is present in the read-state.
 *   - The file still exists on disk.
 *   - mtime, size, and sha256 ALL match the recorded values.
 *
 * Fail-closed: if the state file is corrupt or unparseable, every validate
 * call returns stillValid:false with reason "state corrupt". This means a
 * corrupt cache reverts to current behavior (forced Read) — never grants
 * an edit without verification.
 *
 * Compaction is NOT a factor here — the whole point of Reflex 1 is that
 * a compaction does not invalidate a read whose underlying file hasn't
 * changed. post-compact-mark records compaction occurred but does NOT
 * clear read-state.
 */

import { readFileSync, existsSync, statSync } from 'node:fs';
import { createHash } from 'node:crypto';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const __dirname = dirname(fileURLToPath(import.meta.url));
const DEFAULT_STATE_PATH = resolve(__dirname, '..', 'state', 'read-state.json');

function fingerprintCurrent(filePath) {
  const st = statSync(filePath);
  const sha = createHash('sha256').update(readFileSync(filePath)).digest('hex');
  return {
    mtime_ns: BigInt(Math.round(st.mtimeMs * 1e6)).toString(),
    size_bytes: st.size,
    content_sha256: sha,
  };
}

/**
 * Validate a recorded read.
 *
 * @param {string} filePath - absolute path
 * @param {string} [statePath]
 * @returns {{ stillValid: boolean, reason: string, recordedAt: string|null }}
 */
export function validateRead(filePath, statePath = DEFAULT_STATE_PATH) {
  // Step 1: load state (fail-closed on corruption)
  let state;
  if (!existsSync(statePath)) {
    return { stillValid: false, reason: 'no read-state file', recordedAt: null };
  }
  try {
    state = JSON.parse(readFileSync(statePath, 'utf-8'));
    if (!state || typeof state !== 'object' || !state.reads || typeof state.reads !== 'object') {
      return { stillValid: false, reason: 'state corrupt (shape)', recordedAt: null };
    }
  } catch {
    return { stillValid: false, reason: 'state corrupt (parse)', recordedAt: null };
  }

  const record = state.reads[filePath];
  if (!record) {
    return { stillValid: false, reason: 'file not in read-state', recordedAt: null };
  }

  const recordedAt = record.read_at_iso || null;

  // Step 2: file still exists?
  if (!existsSync(filePath)) {
    return { stillValid: false, reason: 'file missing', recordedAt };
  }

  // Step 3: compare fingerprints
  let current;
  try {
    current = fingerprintCurrent(filePath);
  } catch (err) {
    return { stillValid: false, reason: `stat failed: ${err.message}`, recordedAt };
  }

  if (current.mtime_ns !== record.mtime_ns) {
    return { stillValid: false, reason: 'mtime changed', recordedAt };
  }
  if (current.size_bytes !== record.size_bytes) {
    return { stillValid: false, reason: 'size changed', recordedAt };
  }
  if (current.content_sha256 !== record.content_sha256) {
    return { stillValid: false, reason: 'content hash mismatch', recordedAt };
  }

  return { stillValid: true, reason: 'fingerprint match', recordedAt };
}

/** CLI form — `node read-cache-validate.mjs <path>` prints JSON. */
const isMainModule = import.meta.url === `file://${process.argv[1]}`;
if (isMainModule) {
  const target = process.argv[2];
  if (!target) {
    process.stderr.write('usage: read-cache-validate.mjs <absolute-path> [state-path]\n');
    process.exit(2);
  }
  const result = validateRead(target, process.argv[3]);
  process.stdout.write(JSON.stringify(result) + '\n');
  process.exit(result.stillValid ? 0 : 1);
}
