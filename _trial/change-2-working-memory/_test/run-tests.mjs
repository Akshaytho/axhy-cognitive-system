#!/usr/bin/env node
// run-tests.mjs — Change-2 trial test runner.
// 8 test cases per README. Spawns the CLI as a child process and asserts behavior.

import { promises as fs } from 'node:fs';
import * as path from 'node:path';
import * as os from 'node:os';
import { spawn, spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const CLI = path.resolve(__dirname, '..', 'src', 'working-memory.mjs');
const NODE = process.execPath;

let pass = 0;
let fail = 0;
const lines = [];

function report(name, ok, msg) {
  const tag = ok ? 'PASS' : 'FAIL';
  if (ok) pass++; else fail++;
  const line = `- ${name}: ${tag}${msg ? ' — ' + msg : ''}`;
  lines.push(line);
  console.log(line);
}

async function mktmp(prefix) {
  return await fs.mkdtemp(path.join(os.tmpdir(), `wm-${prefix}-`));
}

function runCli(args, opts = {}) {
  // Synchronous spawn so tests stay simple/sequential.
  const res = spawnSync(NODE, [CLI, ...args], {
    cwd: opts.cwd,
    env: { ...process.env, ...(opts.env || {}) },
    encoding: 'utf8',
    timeout: opts.timeout || 30000,
  });
  return {
    stdout: res.stdout || '',
    stderr: res.stderr || '',
    code: res.status,
    signal: res.signal,
  };
}

function runCliAsync(args, opts = {}) {
  return new Promise((resolve) => {
    const child = spawn(NODE, [CLI, ...args], {
      cwd: opts.cwd,
      env: { ...process.env, ...(opts.env || {}) },
    });
    let stdout = '', stderr = '';
    child.stdout.on('data', (d) => (stdout += d.toString()));
    child.stderr.on('data', (d) => (stderr += d.toString()));
    child.on('close', (code, signal) => resolve({ stdout, stderr, code, signal }));
  });
}

// ---------- Test 1: write survives long-running command ----------
async function test1() {
  const cwd = await mktmp('t1');
  const env = { AXHY_WM_SESSION_ID: 't1-session' };
  const r1 = runCli(['wm_append', 'plan', 'step 1'], { cwd, env });
  if (r1.code !== 0) return report('T1 survives-long-cmd', false, `append exit=${r1.code} stderr=${r1.stderr}`);
  // simulate long-running command
  spawnSync('sleep', ['1']);
  const r2 = runCli(['wm_read', 'plan'], { cwd, env });
  const ok = r2.code === 0 && r2.stdout.trim() === 'step 1';
  return report('T1 survives-long-cmd', ok, ok ? '' : `got "${r2.stdout.trim()}"`);
}

// ---------- Test 2: read returns exactly what was written ----------
async function test2() {
  const cwd = await mktmp('t2');
  const env = { AXHY_WM_SESSION_ID: 't2-session' };
  const r1 = runCli(['wm_append', 'foo', 'the bar'], { cwd, env });
  if (r1.code !== 0) return report('T2 read-roundtrip', false, `append exit=${r1.code}`);
  const r2 = runCli(['wm_read', 'foo'], { cwd, env });
  const ok = r2.code === 0 && r2.stdout.trim() === 'the bar';
  return report('T2 read-roundtrip', ok, ok ? '' : `got "${r2.stdout.trim()}"`);
}

// ---------- Test 3: multiple appends preserve order ----------
async function test3() {
  const cwd = await mktmp('t3');
  const env = { AXHY_WM_SESSION_ID: 't3-session' };
  for (let i = 1; i <= 5; i++) {
    const r = runCli(['wm_append', 'step', `value-${i}`], { cwd, env });
    if (r.code !== 0) return report('T3 order-preserved', false, `append ${i} failed: ${r.stderr}`);
  }
  const r = runCli(['wm_read', 'step'], { cwd, env });
  if (r.stdout.trim() !== 'value-5') {
    return report('T3 order-preserved', false, `latest got "${r.stdout.trim()}"`);
  }
  const raw = await fs.readFile(path.join(cwd, '.claude', 'session-scratch', 'working-memory.md'), 'utf8');
  // Confirm all 5 entries exist in chronological order
  const matches = raw.match(/value-\d+/g) || [];
  const ok = matches.join(',') === 'value-1,value-2,value-3,value-4,value-5';
  return report('T3 order-preserved', ok, ok ? '' : `entries: ${matches.join(',')}`);
}

// ---------- Test 4: concurrent writes don't clobber ----------
async function test4() {
  const cwd = await mktmp('t4');
  const env = { AXHY_WM_SESSION_ID: 't4-session' };
  const promises = [];
  for (let i = 0; i < 10; i++) {
    promises.push(runCliAsync(['wm_append', 'concurrent', `val-${i}`], { cwd, env }));
  }
  const results = await Promise.all(promises);
  const failed = results.filter((r) => r.code !== 0);
  if (failed.length) {
    return report('T4 concurrent-writes', false, `${failed.length} processes failed: ${failed[0].stderr}`);
  }
  const raw = await fs.readFile(path.join(cwd, '.claude', 'session-scratch', 'working-memory.md'), 'utf8');
  const found = new Set();
  for (const m of raw.matchAll(/val-(\d+)/g)) found.add(Number(m[1]));
  const missing = [];
  for (let i = 0; i < 10; i++) if (!found.has(i)) missing.push(i);
  // Also verify NO duplicates by counting matches
  const all = [...raw.matchAll(/val-(\d+)/g)].map((m) => m[1]);
  const dupCheck = all.length === 10;
  const ok = missing.length === 0 && dupCheck;
  return report('T4 concurrent-writes', ok, ok ? '' : `missing=${missing.join(',')} total=${all.length}`);
}

// ---------- Test 5: sub-agent shares cwd ----------
async function test5() {
  const cwd = await mktmp('t5');
  const env = { AXHY_WM_SESSION_ID: 'test-sub-agent-shared' };
  // Run two child processes with same cwd + env (simulating parent + sub-agent)
  const [r1, r2] = await Promise.all([
    runCliAsync(['wm_append', 'k1', 'v1'], { cwd, env }),
    runCliAsync(['wm_append', 'k2', 'v2'], { cwd, env }),
  ]);
  if (r1.code !== 0 || r2.code !== 0) {
    return report('T5 subagent-shares', false, `appends failed r1=${r1.code} r2=${r2.code}`);
  }
  const raw = await fs.readFile(path.join(cwd, '.claude', 'session-scratch', 'working-memory.md'), 'utf8');
  // Verify both keys land in the SAME session section
  const sessHeader = '# Session test-sub-agent-shared';
  const idx = raw.indexOf(sessHeader);
  if (idx < 0) return report('T5 subagent-shares', false, 'session header missing');
  // Look for both keys after the header (only one session section so this is fine)
  const tail = raw.slice(idx);
  const ok = tail.includes('## key: k1') && tail.includes('## key: k2') && tail.includes('v1') && tail.includes('v2');
  return report('T5 subagent-shares', ok, ok ? '' : 'keys missing from shared session');
}

// ---------- Test 6: compaction-survival (fresh process, same env) ----------
async function test6() {
  const cwd = await mktmp('t6');
  const env = { AXHY_WM_SESSION_ID: 't6-compaction' };
  for (let i = 1; i <= 5; i++) {
    const r = runCli(['wm_append', 'k', `entry-${i}`], { cwd, env });
    if (r.code !== 0) return report('T6 compaction-survives', false, `append ${i} failed`);
  }
  // Fresh process: simulated by re-spawning the CLI (each spawn is a fresh process anyway)
  const r = runCli(['wm_read', 'k'], { cwd, env });
  if (r.stdout.trim() !== 'entry-5') {
    return report('T6 compaction-survives', false, `read got "${r.stdout.trim()}"`);
  }
  const raw = await fs.readFile(path.join(cwd, '.claude', 'session-scratch', 'working-memory.md'), 'utf8');
  const found = (raw.match(/entry-\d+/g) || []).join(',');
  const ok = found === 'entry-1,entry-2,entry-3,entry-4,entry-5';
  return report('T6 compaction-survives', ok, ok ? '' : `entries: ${found}`);
}

// ---------- Test 7: different session_ids don't cross-contaminate ----------
async function test7() {
  const cwd = await mktmp('t7');
  const rA = runCli(['wm_append', 'secret', 'A'], { cwd, env: { AXHY_WM_SESSION_ID: 'sess-A' } });
  const rB = runCli(['wm_append', 'secret', 'B'], { cwd, env: { AXHY_WM_SESSION_ID: 'sess-B' } });
  if (rA.code !== 0 || rB.code !== 0) {
    return report('T7 session-isolation', false, 'append failed');
  }
  const readA = runCli(['wm_read', 'secret'], { cwd, env: { AXHY_WM_SESSION_ID: 'sess-A' } });
  const readB = runCli(['wm_read', 'secret'], { cwd, env: { AXHY_WM_SESSION_ID: 'sess-B' } });
  const okIsolation = readA.stdout.trim() === 'A' && readB.stdout.trim() === 'B';
  const raw = await fs.readFile(path.join(cwd, '.claude', 'session-scratch', 'working-memory.md'), 'utf8');
  const bothSessionsPresent = raw.includes('# Session sess-A') && raw.includes('# Session sess-B');
  const ok = okIsolation && bothSessionsPresent;
  return report('T7 session-isolation', ok, ok ? '' : `A="${readA.stdout.trim()}" B="${readB.stdout.trim()}"`);
}

// ---------- Test 8: read-only / disk error mode ----------
async function test8() {
  const cwd = await mktmp('t8');
  // Make cwd read-only so that the wrapper cannot mkdir .claude/session-scratch
  await fs.chmod(cwd, 0o555);
  try {
    const env = { AXHY_WM_SESSION_ID: 't8-readonly' };
    const r = runCli(['wm_append', 'k', 'v'], { cwd, env });
    const stderrLower = (r.stderr || '').toLowerCase();
    const hasErrCode = /eacces|erofs|read-only|eperm|enospc/.test(stderrLower);
    const exitedNonZero = r.code !== 0 && r.code !== null;
    const ok = hasErrCode && exitedNonZero;
    return report('T8 disk-error-graceful', ok, ok ? '' : `code=${r.code} stderr=${r.stderr.trim()}`);
  } finally {
    // Restore so cleanup works
    try { await fs.chmod(cwd, 0o755); } catch {}
  }
}

// ---------- main ----------

async function main() {
  console.log('# Change-2 working-memory trial — test runner');
  console.log(`# CLI: ${CLI}`);
  console.log('');

  const tests = [test1, test2, test3, test4, test5, test6, test7, test8];
  for (const t of tests) {
    try {
      await t();
    } catch (err) {
      report(t.name, false, `threw ${err && err.message}`);
    }
  }
  console.log('');
  console.log(`RESULT: ${pass}/${pass + fail} PASS, ${fail}/${pass + fail} FAIL`);
  process.exit(fail === 0 ? 0 : 1);
}

main();
