#!/usr/bin/env node
/**
 * [ORCHESTRATOR_EXCEPTION] Trial Change-3 test runner; focused trial work.
 *
 * Runs 8 strict tests against the trial blocking firewall hook.
 * Each test forks node on the hook source with simulated stdin payload,
 * collects exit code + stderr + timing, asserts expected outcome.
 *
 * Run: node _trial/change-3-memory-firewall-block/_test/run-tests.mjs
 * Exits non-zero if any case fails.
 */

import { spawn } from 'node:child_process';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { performance } from 'node:perf_hooks';
import { writeFileSync, readFileSync, existsSync, copyFileSync, unlinkSync } from 'node:fs';

const __dirname = dirname(fileURLToPath(import.meta.url));
const HOOK = resolve(__dirname, '..', 'src', 'storage-firewall-block.mjs');
const CLASSIFIER = resolve(__dirname, '..', '..', '..', 'src', 'memory-firewall', 'classifier.mjs');

const CASES = [];
let pass = 0;
let fail = 0;

function record(name, ok, detail) {
  CASES.push({ name, ok, detail });
  if (ok) pass++; else fail++;
  process.stdout.write(`${ok ? 'PASS' : 'FAIL'}  ${name}${detail ? '  ' + detail : ''}\n`);
}

function runHook(stdinPayload, env = {}) {
  return new Promise((resolveP) => {
    const started = performance.now();
    const child = spawn(process.execPath, [HOOK], {
      env: { ...process.env, ...env },
      stdio: ['pipe', 'pipe', 'pipe'],
    });
    let stderr = '';
    let stdout = '';
    child.stderr.on('data', (d) => { stderr += d.toString(); });
    child.stdout.on('data', (d) => { stdout += d.toString(); });
    child.on('close', (code) => {
      resolveP({
        exitCode: code,
        stderr,
        stdout,
        ms: performance.now() - started,
      });
    });
    if (typeof stdinPayload === 'string') {
      child.stdin.write(stdinPayload);
    } else if (stdinPayload != null) {
      child.stdin.write(JSON.stringify(stdinPayload));
    }
    child.stdin.end();
  });
}

function makeInput(toolName, filePath, content) {
  return { tool_name: toolName, tool_input: { file_path: filePath, content } };
}

// T1: Bad content blocked
async function t1() {
  // Write to a core mind file with product-term contamination
  const input = makeInput(
    'Write',
    '/Users/foo/axhy-cognitive-system/memory/base/CORE_MIND.md',
    'Workers should check in before starting their cleaning visit. Supervisors verify.'
  );
  const r = await runHook(input);
  const ok = r.exitCode === 2 && /MEMORY FIREWALL.*BLOCK/.test(r.stderr);
  record('T1 bad-blocked (core_mind + product terms)', ok, `exit=${r.exitCode} ms=${r.ms.toFixed(1)}`);
  return r;
}

// T2: Good content passes
async function t2() {
  // Valid project memory feedback file
  const input = makeInput(
    'Write',
    '/Users/foo/axhy-cognitive-system/memory/base/feedback_keep_indexes_warm.md',
    'Sprint 14 milestone shipped: deployed the new caching layer to production successfully.'
  );
  const r = await runHook(input);
  const ok = r.exitCode === 0;
  record('T2 good-passes (project_memory)', ok, `exit=${r.exitCode} ms=${r.ms.toFixed(1)}`);
  return r;
}

// T3: Non-memory path untouched
async function t3() {
  const input = makeInput(
    'Write',
    '/Users/foo/axhy-cognitive-system/src/routes/whatever.mjs',
    'export function hello() { return "world"; }'
  );
  const r = await runHook(input);
  // Must exit 0 with NO classifier output (fast path)
  const ok = r.exitCode === 0 && !/MEMORY FIREWALL/.test(r.stderr);
  record('T3 non-memory fast-path', ok, `exit=${r.exitCode} ms=${r.ms.toFixed(1)}`);
  return r;
}

// T4: Empty content
async function t4() {
  const input = makeInput(
    'Write',
    '/Users/foo/axhy-cognitive-system/memory/v3/feedback_x.md',
    ''
  );
  const r = await runHook(input);
  const ok = r.exitCode === 0;
  record('T4 empty content allowed', ok, `exit=${r.exitCode} ms=${r.ms.toFixed(1)}`);
  return r;
}

// T5: Large content 1MB+
async function t5() {
  // Build 1.1MB of safe project_memory content
  const base = 'Sprint 12 milestone deployed: caching layer shipped successfully. ';
  const big = base.repeat(Math.ceil((1.1 * 1024 * 1024) / base.length));
  const input = makeInput(
    'Write',
    '/Users/foo/axhy-cognitive-system/memory/v3/project_status.md',
    big
  );
  const t0 = performance.now();
  const r = await runHook(input);
  const elapsed = performance.now() - t0;
  // Must finish under 2s AND must exit 0 (head-scan finds only safe content)
  const ok = r.exitCode === 0 && elapsed < 2000;
  record('T5 large content (1.1MB)', ok, `exit=${r.exitCode} elapsed=${elapsed.toFixed(0)}ms`);
  return r;
}

// T6: Multiple violations in same file
async function t6() {
  // Core mind file with multiple product terms PLUS external research indicators
  const input = makeInput(
    'Write',
    '/Users/foo/axhy-cognitive-system/memory/base/CORE_MIND.md',
    'Workers and supervisors need this. According to research from a paper at https://arxiv.org/x, tenants should be isolated.'
  );
  const r = await runHook(input);
  // Should report BOTH core_mind_contamination AND external_research
  const hasContam = /core_mind_contamination/.test(r.stderr);
  const hasExternal = /external_research/.test(r.stderr);
  const ok = r.exitCode === 2 && hasContam && hasExternal;
  record('T6 multi-violation report', ok, `exit=${r.exitCode} contam=${hasContam} ext=${hasExternal}`);
  return r;
}

// T7: Two simultaneous writes
async function t7() {
  const bad = makeInput(
    'Write',
    '/Users/foo/axhy-cognitive-system/memory/base/CORE_MIND.md',
    'Workers should authenticate before cleaning.'
  );
  const good = makeInput(
    'Write',
    '/Users/foo/axhy-cognitive-system/memory/v3/feedback_z.md',
    'Reasoning principle: confidence must drop when assumptions are not verified.'
  );
  // Note: 'good' contains core reasoning terms but no product terms -> core_principle category -> blocked.
  // We want one BAD and one allowed. Use a safer 'good' payload.
  const trulyGood = makeInput(
    'Write',
    '/Users/foo/axhy-cognitive-system/memory/v3/project_x.md',
    'Sprint 9 milestone deployed and shipped successfully to all tenants of staging.'
  );
  // 'tenants' is a product term too -> product_rule category (not blocked, just classified).
  // Use neutral project status instead:
  const neutralGood = makeInput(
    'Write',
    '/Users/foo/axhy-cognitive-system/memory/v3/project_x.md',
    'Sprint 9 milestone deployed and shipped to staging successfully.'
  );
  const [rBad, rGood] = await Promise.all([runHook(bad), runHook(neutralGood)]);
  const ok = rBad.exitCode === 2 && rGood.exitCode === 0;
  record('T7 race (concurrent independent)', ok, `bad=${rBad.exitCode} good=${rGood.exitCode}`);
  return [rBad, rGood];
}

// T8: Classifier crash -> fail-safe (block)
async function t8() {
  // Temporarily swap the classifier with a throwing stub so the trial hook's
  // dynamic import resolves to a module whose validateCorePrinciplePromotion
  // throws. We restore the original classifier no matter what.
  const backup = CLASSIFIER + '.bak';
  copyFileSync(CLASSIFIER, backup);
  let restored = false;
  try {
    const throwingStub = `
export function classifyKnowledge() { throw new Error('STUB CRASH classify'); }
export function validateCorePrinciplePromotion() { throw new Error('STUB CRASH promotion'); }
export function validateEnterpriseStandardWeakening() { throw new Error('STUB CRASH weakening'); }
`;
    writeFileSync(CLASSIFIER, throwingStub);

    const input = makeInput(
      'Write',
      '/Users/foo/axhy-cognitive-system/memory/base/CORE_MIND.md',
      'Some content that triggers the classifier path.'
    );
    const r = await runHook(input);
    // Restore BEFORE asserting so a failed assertion does not leave broken state.
    copyFileSync(backup, CLASSIFIER);
    unlinkSync(backup);
    restored = true;

    const ok = r.exitCode === 2 && /Fail-closed/.test(r.stderr);
    record('T8 fail-safe on classifier crash', ok, `exit=${r.exitCode}`);
    return r;
  } finally {
    if (!restored && existsSync(backup)) {
      copyFileSync(backup, CLASSIFIER);
      unlinkSync(backup);
    }
  }
}

async function main() {
  process.stdout.write('Change-3 trial hook: 8 strict cases\n');
  process.stdout.write('-----------------------------------\n');
  await t1();
  await t2();
  await t3();
  await t4();
  await t5();
  await t6();
  await t7();
  await t8();
  process.stdout.write('-----------------------------------\n');
  process.stdout.write(`RESULT: ${pass}/${pass + fail} PASS\n`);
  process.exit(fail === 0 ? 0 : 1);
}

main().catch((err) => {
  process.stderr.write(`runner crashed: ${err.stack || err.message}\n`);
  process.exit(1);
});
