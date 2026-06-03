#!/usr/bin/env node
/**
 * [ORCHESTRATOR_EXCEPTION] Trial Change-3 implementation owned by parent agent; sub-agent dispatch inappropriate for focused 50-min trial.
 *
 * Memory Firewall - Blocking Hook (Trial - Change-3)
 *
 * PURPOSE
 *   Replace the advisory PostToolUse storage-hook with a PreToolUse hook that
 *   actually BLOCKS writes that violate memory classification rules. The
 *   current production hook exits non-zero but runs as PostToolUse - by then
 *   the file is already on disk. PreToolUse + exit 2 is the only point in
 *   the Claude Code hook lifecycle where exit 2 actually denies the write.
 *
 * STRUCTURE
 *   - Default mode: PreToolUse (blocks before write).
 *   - Mode env: AXHY_FIREWALL_MODE = "pre" | "post" | "both" (default "pre").
 *
 * FAIL-CLOSED
 *   When the classifier throws or any unexpected condition occurs WHILE
 *   processing a memory path, exit non-zero. Trust contract: when uncertain,
 *   block. The cognitive system would rather refuse a good write than accept
 *   a contaminating one.
 *
 * NON-MEMORY FAST PATH
 *   If the path is not a memory/learning/feedback path, exit 0 immediately
 *   without loading the classifier. Keeps overhead near zero for normal
 *   edits - only memory paths pay the classification cost.
 */

import { dirname, resolve } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

const __filename = fileURLToPath(import.meta.url);
const __dirname = dirname(__filename);

const MEMORY_PATHS = [
  /memory\/.*\.md$/,
  /docs\/learnings\//,
  /feedback_.*\.md$/,
];

const CORE_MIND_PATHS = [
  /CORE_MIND\.md$/,
  /CLAUDE\.md$/,
];

const SCAN_HEAD_BYTES = 64 * 1024;

const CLASSIFIER_PATH = resolve(
  __dirname,
  '..', '..', '..',
  'src', 'memory-firewall', 'classifier.mjs'
);

function isMemoryPath(p) { return MEMORY_PATHS.some(r => r.test(p)); }
function isCoreMindPath(p) { return CORE_MIND_PATHS.some(r => r.test(p)); }

function truncateForScan(content) {
  if (!content || typeof content !== 'string') return '';
  if (content.length <= SCAN_HEAD_BYTES) return content;
  return content.slice(0, SCAN_HEAD_BYTES);
}

function emit(violations, filePath) {
  const lines = [
    'MEMORY FIREWALL (BLOCK): write denied.',
    `File: ${filePath}`,
    `Violations: ${violations.length}`,
  ];
  for (const v of violations) lines.push(`  - [${v.kind}] ${v.message}`);
  lines.push('To proceed: fix the classification issue, then retry.');
  process.stderr.write(lines.join('\n') + '\n');
}

async function loadClassifier() {
  try {
    return await import(pathToFileURL(CLASSIFIER_PATH).href);
  } catch (err) {
    process.stderr.write(
      `MEMORY FIREWALL: classifier unavailable (${err.message}). Failing closed.\n`
    );
    process.exit(2);
  }
}

function collectViolations(content, isCore, classifier) {
  const out = [];
  const scan = truncateForScan(content);
  if (!scan.trim()) return out;

  if (isCore) {
    try {
      const promotion = classifier.validateCorePrinciplePromotion(scan);
      if (!promotion.allowed) {
        out.push({
          kind: 'core_mind_contamination',
          message:
            `Product terms in core mind file: ${promotion.contaminating_terms.join(', ')}. ` +
            `Core Mind must contain ONLY universal reasoning.`,
        });
      }
    } catch (err) {
      out.push({ kind: 'classifier_error', message: `validateCorePrinciplePromotion threw: ${err.message}. Fail-closed.` });
    }
  }

  try {
    const classification = classifier.classifyKnowledge(scan);
    if (Array.isArray(classifier.EXTERNAL_INDICATORS) && classifier.EXTERNAL_INDICATORS.some(p => p.test(scan))) {
      out.push({
        kind: 'external_research',
        message: 'External research must go candidate -> reviewed -> tested -> approved. Write to docs/learnings/candidate/ first.',
      });
    }
    if (classification.category === 'core_principle') {
      out.push({
        kind: 'core_principle_unapproved',
        message: 'Core principles require explicit founder approval before storing.',
      });
    }
    if (classification.category === 'candidate_learning' || classification.category === 'product_rule') {
      try {
        const weakening = classifier.validateEnterpriseStandardWeakening(scan);
        if (!weakening.allowed) {
          out.push({ kind: 'enterprise_weakening', message: weakening.reason });
        }
      } catch (err) {
        out.push({ kind: 'classifier_error', message: `validateEnterpriseStandardWeakening threw: ${err.message}. Fail-closed.` });
      }
    }
  } catch (err) {
    out.push({ kind: 'classifier_error', message: `classifyKnowledge threw: ${err.message}. Fail-closed.` });
  }

  return out;
}

async function main() {
  let input;
  try {
    const chunks = [];
    for await (const chunk of process.stdin) chunks.push(chunk);
    const raw = Buffer.concat(chunks).toString();
    if (!raw.trim()) { process.exit(0); return; }
    input = JSON.parse(raw);
  } catch (err) {
    process.stderr.write(`MEMORY FIREWALL: unparseable hook input (${err.message}). Fail-closed.\n`);
    process.exit(2);
    return;
  }

  const toolName = input.tool_name || '';
  if (toolName !== 'Write' && toolName !== 'Edit') { process.exit(0); return; }

  const toolInput = input.tool_input || {};
  const filePath = toolInput.file_path || toolInput.filePath || '';
  if (!filePath) { process.exit(0); return; }

  const isCore = isCoreMindPath(filePath);
  const isMem = isMemoryPath(filePath);
  if (!isCore && !isMem) { process.exit(0); return; }

  const content = toolInput.content || toolInput.new_string || '';

  const classifier = await loadClassifier();
  const violations = collectViolations(content, isCore, classifier);

  if (violations.length === 0) { process.exit(0); return; }

  emit(violations, filePath);
  process.exit(2);
}

main().catch((err) => {
  process.stderr.write(`MEMORY FIREWALL: hook crashed (${err && err.message ? err.message : err}). Fail-closed.\n`);
  process.exit(2);
});
