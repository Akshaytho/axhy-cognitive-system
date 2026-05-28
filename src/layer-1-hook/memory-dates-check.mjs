#!/usr/bin/env node

/**
 * [ORCHESTRATOR_EXCEPTION] sub-agent dispatched by parent for this exact task.
 * Layer 1: memory-dates-check.mjs — standalone pre-commit utility.
 *
 * Scans staged additions in memory/, docs/learnings/, and docs/retros/
 * for relative-time tokens ("today", "recently", "this session", "now",
 * "yesterday", "tomorrow", "last week", "this week", "next session")
 * and warns when found. Relative dates rot the moment they are written:
 * "today" stops being today the instant a future embodiment reads it.
 *
 * Why: memory and learning files are read across sessions. A "today"
 * scribbled in March becomes a confusing artifact in May. Absolute
 * dates (YYYY-MM-DD) survive intact. A nudge at commit time catches
 * the slip before it ossifies.
 *
 * Bypass mechanisms:
 *   None — warning-only, never blocks. If a relative phrase is
 *   deliberate (e.g., quoting source material), ignore the warning.
 *
 * Fail-open: any git or parse error exits 0 silently. The script
 * never breaks the commit due to its own bug, and never blocks at all.
 */

import { execSync } from 'node:child_process';

const REPO_ROOT =
  process.env.CLAUDE_PROJECT_DIR ||
  process.env.AXHY_REPO_ROOT ||
  process.cwd();

const WATCHED_PREFIXES = ['memory/', 'docs/learnings/', 'docs/retros/'];

// Whole-word patterns, case-insensitive. "now" excludes "knowledge", "known",
// "snow", etc. by requiring word boundaries.
const PATTERNS = [
  { token: 'today', re: /\btoday\b/i },
  { token: 'recently', re: /\brecently\b/i },
  { token: 'this session', re: /\bthis session\b/i },
  { token: 'now', re: /\bnow\b/i },
  { token: 'yesterday', re: /\byesterday\b/i },
  { token: 'tomorrow', re: /\btomorrow\b/i },
  { token: 'last week', re: /\blast week\b/i },
  { token: 'this week', re: /\bthis week\b/i },
  { token: 'next session', re: /\bnext session\b/i },
];

function runGit(args) {
  return execSync(`git ${args}`, {
    cwd: REPO_ROOT,
    encoding: 'utf-8',
    stdio: ['ignore', 'pipe', 'ignore'],
  });
}

function stagedFiles() {
  let raw;
  try {
    raw = runGit('diff --cached --name-only');
  } catch {
    return null;
  }
  return raw
    .split('\n')
    .map(s => s.trim())
    .filter(Boolean);
}

function isWatched(path) {
  return WATCHED_PREFIXES.some(p => path.startsWith(p));
}

function scanFile(path) {
  let diff;
  try {
    diff = runGit(`diff --cached -- "${path}"`);
  } catch {
    return [];
  }

  const hits = [];
  // Track post-image line numbers for added lines.
  let newLineNo = 0;
  const lines = diff.split('\n');
  for (const line of lines) {
    const hunk = line.match(/^@@ .* \+(\d+)(?:,\d+)? @@/);
    if (hunk) {
      newLineNo = parseInt(hunk[1], 10) - 1;
      continue;
    }
    if (line.startsWith('+++') || line.startsWith('---')) continue;
    if (line.startsWith('+')) {
      newLineNo += 1;
      const added = line.slice(1);
      for (const { token, re } of PATTERNS) {
        if (re.test(added)) {
          hits.push({
            line: newLineNo,
            token,
            snippet: added.trim().slice(0, 120),
          });
        }
      }
    } else if (line.startsWith(' ')) {
      newLineNo += 1;
    }
    // '-' lines: do not advance newLineNo
  }
  return hits;
}

function main() {
  const files = stagedFiles();
  if (files === null) {
    // Not a git repo or git failed — fail-open
    process.exit(0);
    return;
  }

  const watched = files.filter(isWatched);
  if (watched.length === 0) {
    process.exit(0);
    return;
  }

  for (const path of watched) {
    const hits = scanFile(path);
    for (const h of hits) {
      process.stderr.write(
        `⚠️  memory-dates: ${path}:${h.line} matched "${h.token}" — "${h.snippet}" (use absolute date)\n`
      );
    }
  }

  process.exit(0);
}

main();
