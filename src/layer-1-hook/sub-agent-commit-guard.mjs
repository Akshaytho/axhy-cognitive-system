#!/usr/bin/env node

/**
 * Layer 1: sub-agent-commit-guard.mjs — PreToolUse hook on Bash.
 *
 * Blocks `git commit` and `git push` from this workspace unless the
 * command includes the [ORCHESTRATOR_APPROVED] marker. Enforces the
 * batch-commit pattern from the Phase A handoff: sub-agents STAGE
 * (git add) but DO NOT COMMIT; the orchestrator does the final commit
 * after batch review.
 *
 * Why: in earlier sessions, sub-agents would individually commit their
 * fragment of a multi-step refactor, producing 8-12 commits where one
 * coherent batch was the right unit. Cross-cutting bug patterns
 * (Bug 1 + Bug 2 of session_handoff_phase_a_orchestrator_pattern.md
 * are the canonical example) were impossible to detect across
 * fragmented commits. A structural gate here forces the discipline.
 *
 * Marker semantics:
 *   [ORCHESTRATOR_APPROVED] — explicit orchestrator approval for this
 *     commit/push. Include it as a substring in the Bash command (e.g.
 *     inside the commit message, the description field, or anywhere
 *     in the command string).
 *
 * Audit: every commit/push attempt is recorded at
 *   /tmp/axhy-{hash}-commit-guard-audit.jsonl
 * with timestamp, command preview (first 200 chars), and decision.
 *
 * Detection scope:
 *   Triggers on tool_input.command matching /^\s*git\s+(commit|push)\b/.
 *   git status / git log / git diff / git add pass through (exit 0).
 *
 * Bypass mechanisms:
 *   - [ORCHESTRATOR_APPROVED] marker in command — intentional commit
 *   - [ORCHESTRATOR_EXCEPTION] marker in command — emergency override
 *   - AXHY_COMMIT_GUARD=off env — fully disables the hook
 *
 * Fail-open: any parse or state error exits 0 (allow). The hook never
 * blocks a commit due to its own bug.
 */

import { appendFileSync } from 'node:fs';
import { createHash } from 'node:crypto';

const REPO_ROOT =
  process.env.CLAUDE_PROJECT_DIR ||
  process.env.AXHY_REPO_ROOT ||
  process.cwd();
const REPO_HASH = createHash('md5').update(REPO_ROOT).digest('hex').slice(0, 8);
const AUDIT_LOG = `/tmp/axhy-${REPO_HASH}-commit-guard-audit.jsonl`;

const COMMIT_PATTERN = /^\s*git\s+(commit|push)\b/;
const APPROVED_MARKER = '[ORCHESTRATOR_APPROVED]';
const EXCEPTION_MARKER = '[ORCHESTRATOR_EXCEPTION]';

function audit(entry) {
  try {
    appendFileSync(
      AUDIT_LOG,
      JSON.stringify({ ts: Date.now(), ...entry }) + '\n'
    );
  } catch {
    // Audit is best-effort. Never block over a log write error.
  }
}

function block(message) {
  process.stderr.write(message);
  process.exit(2);
}

async function main() {
  if (process.env.AXHY_COMMIT_GUARD === 'off') {
    process.exit(0);
    return;
  }

  let input;
  try {
    const chunks = [];
    for await (const chunk of process.stdin) chunks.push(chunk);
    const raw = Buffer.concat(chunks).toString();
    input = raw.trim() ? JSON.parse(raw) : {};
  } catch {
    // Bad input → fail open. Real Claude Code input is always valid JSON.
    process.exit(0);
    return;
  }

  const toolName = input.tool_name || '';
  const toolInput = input.tool_input || {};
  const command = typeof toolInput.command === 'string' ? toolInput.command : '';

  // Only inspect Bash. Defensive — settings.json should already filter.
  if (toolName !== 'Bash') {
    process.exit(0);
    return;
  }

  // Pass through non-commit/push Bash.
  if (!COMMIT_PATTERN.test(command)) {
    process.exit(0);
    return;
  }

  const preview = command.slice(0, 200);

  // Bypass paths.
  if (command.includes(APPROVED_MARKER)) {
    audit({ decision: 'allow', reason: 'approved_marker', preview });
    process.exit(0);
    return;
  }
  if (command.includes(EXCEPTION_MARKER)) {
    audit({ decision: 'allow', reason: 'exception_marker', preview });
    process.exit(0);
    return;
  }

  audit({ decision: 'block', reason: 'no_marker', preview });

  block(
    `⛔ COMMIT GUARD: git commit/push requires [ORCHESTRATOR_APPROVED] marker.\n\n` +
      `This workspace uses the batch-commit pattern: sub-agents stage with\n` +
      `\`git add\`, the orchestrator does the final commit after batch review\n` +
      `(test suite, pattern scanner, memory consolidation, cross-cutting fixes).\n\n` +
      `Resolution paths:\n` +
      `  1. If you are the orchestrator and this commit is intentional, include\n` +
      `     [ORCHESTRATOR_APPROVED] anywhere in the command string\n` +
      `     (e.g. inside the commit message via -m "... [ORCHESTRATOR_APPROVED]").\n` +
      `  2. If you are a sub-agent, stop committing — \`git add\` your changes\n` +
      `     and return to the orchestrator for batch review.\n` +
      `  3. Emergency override: prefix any input field with [ORCHESTRATOR_EXCEPTION].\n\n` +
      `Disable for ops: AXHY_COMMIT_GUARD=off\n` +
      `Audit log: ${AUDIT_LOG}\n`
  );
}

main().catch(() => {
  // Hook bug → fail open. Never block a commit on our error.
  process.exit(0);
});
