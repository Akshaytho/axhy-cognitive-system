#!/usr/bin/env node

/**
 * [ORCHESTRATOR_EXCEPTION] sub-agent dispatched by parent for this exact task.
 * Layer 1: vision-anchor-size-check.mjs — standalone pre-commit utility.
 *
 * Warns when docs/VISION_ANCHOR.md grows past a soft size threshold.
 * The intent is to nudge toward the "rethink_memory" pattern: wholesale
 * rewrite preserving only non-outdated content, rather than appending
 * more sections until the doc decays into a scrapbook.
 *
 * Why: VISION_ANCHOR is meant to be a tight north-star statement that a
 * future embodiment can re-read in seconds. Accumulation defeats that
 * purpose. A warning every commit keeps the size visible without ever
 * blocking the workflow.
 *
 * Threshold (env-configurable):
 *   AXHY_VISION_ANCHOR_THRESHOLD (default 8000 characters)
 *
 * Bypass mechanisms:
 *   None — this is warning-only. It never blocks a commit. Ignore the
 *   warning if a deliberate accumulation is intended; rethink when ready.
 *
 * Fail-open: any read, stat, or parse error exits 0 silently. The script
 * never breaks the commit due to its own bug, and never blocks at all.
 */

import { existsSync, readFileSync } from 'node:fs';
import { join } from 'node:path';

const REPO_ROOT =
  process.env.CLAUDE_PROJECT_DIR ||
  process.env.AXHY_REPO_ROOT ||
  process.cwd();

const DEFAULT_THRESHOLD = 8000;
const THRESHOLD = parseInt(
  process.env.AXHY_VISION_ANCHOR_THRESHOLD || String(DEFAULT_THRESHOLD),
  10
);

const ANCHOR_PATH = join(REPO_ROOT, 'docs', 'VISION_ANCHOR.md');

function main() {
  if (!existsSync(ANCHOR_PATH)) {
    process.exit(0);
    return;
  }

  let size;
  try {
    size = readFileSync(ANCHOR_PATH, 'utf-8').length;
  } catch {
    // Fail-open on read error
    process.exit(0);
    return;
  }

  if (size > THRESHOLD) {
    process.stderr.write(
      `⚠️  VISION_ANCHOR.md is ${size} chars (over threshold of ${THRESHOLD}).\n` +
        `    Consider the rethink_memory pattern: wholesale rewrite preserving\n` +
        `    only non-outdated content, rather than appending more sections.\n` +
        `    See: docs/CLAUDE.md methodology rule "Rethink, don't accumulate"\n`
    );
  }

  process.exit(0);
}

main();
