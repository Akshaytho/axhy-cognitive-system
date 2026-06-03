#!/usr/bin/env node
// run-tests.mjs — exercises the 8 contract cases for session-end-retro.mjs.
//
// Each test:
//   - sets up an isolated output dir under _test/retros-output/{TID}/
//   - spawns the hook with crafted stdin
//   - asserts file shape / frontmatter / timing
//   - prints `[TX] <name>: PASS|FAIL (<reason>)`
//
// Final line: `RESULT: N/8 PASS, M/8 FAIL`.

import { spawn } from "node:child_process";
import { existsSync, mkdirSync, readdirSync, readFileSync, writeFileSync, rmSync, statSync } from "node:fs";
import { dirname, resolve, join } from "node:path";
import { fileURLToPath } from "node:url";
import os from "node:os";

const __dirname = dirname(fileURLToPath(import.meta.url));
const TRIAL_ROOT = resolve(__dirname, "..");
const HOOK_PATH = resolve(TRIAL_ROOT, "src", "session-end-retro.mjs");
const OUTPUT_BASE = resolve(__dirname, "retros-output");

// Find an existing real transcript JSONL to use in tests.
function findRealTranscript() {
  const projDir = resolve(os.homedir(), ".claude", "projects", "-Users-thotaakshay-eclean-workspace");
  if (!existsSync(projDir)) return null;
  const files = readdirSync(projDir).filter((f) => f.endsWith(".jsonl"));
  if (files.length === 0) return null;
  // pick the largest non-empty one
  let best = null;
  let bestSize = 0;
  for (const f of files) {
    const p = join(projDir, f);
    try {
      const s = statSync(p);
      if (s.size > bestSize) { bestSize = s.size; best = p; }
    } catch {}
  }
  return best;
}

function runHook({ stdin, outputDir, timeoutMs = 8000 }) {
  return new Promise((res) => {
    const env = { ...process.env, AXHY_RETRO_OUTPUT_DIR: outputDir };
    const start = Date.now();
    const child = spawn(process.execPath, [HOOK_PATH], { env, stdio: ["pipe", "pipe", "pipe"] });
    let stdout = "";
    let stderr = "";
    child.stdout.on("data", (d) => { stdout += d.toString(); });
    child.stderr.on("data", (d) => { stderr += d.toString(); });
    const killer = setTimeout(() => {
      try { child.kill("SIGKILL"); } catch {}
    }, timeoutMs);
    child.on("close", (code) => {
      clearTimeout(killer);
      res({ code, stdout, stderr, elapsedMs: Date.now() - start });
    });
    child.on("error", (e) => {
      clearTimeout(killer);
      res({ code: -1, stdout, stderr: stderr + `\nspawn error: ${e.message}`, elapsedMs: Date.now() - start });
    });
    if (stdin !== null && stdin !== undefined) {
      child.stdin.write(stdin);
    }
    child.stdin.end();
  });
}

function freshOutputDir(name) {
  const dir = join(OUTPUT_BASE, name);
  if (existsSync(dir)) rmSync(dir, { recursive: true, force: true });
  mkdirSync(dir, { recursive: true });
  return dir;
}

function listRetroFiles(dir) {
  if (!existsSync(dir)) return [];
  return readdirSync(dir).filter((f) => f.startsWith("auto-") && f.endsWith(".md"));
}

function parseFrontmatter(text) {
  const m = text.match(/^---\n([\s\S]*?)\n---/);
  if (!m) return null;
  const fm = {};
  for (const line of m[1].split("\n")) {
    const idx = line.indexOf(":");
    if (idx < 0) continue;
    const k = line.slice(0, idx).trim();
    const v = line.slice(idx + 1).trim();
    fm[k] = v;
  }
  return fm;
}

const results = [];
function record(id, name, pass, reason = "") {
  results.push({ id, name, pass, reason });
  const tag = pass ? "PASS" : "FAIL";
  console.log(`[T${id}] ${name}: ${tag}${reason ? ` (${reason})` : ""}`);
}

async function test1_normal() {
  const dir = freshOutputDir("t1");
  const transcript = findRealTranscript();
  if (!transcript) {
    record(1, "normal session-end", false, "no real transcript available in ~/.claude/projects/");
    return;
  }
  const stdin = JSON.stringify({
    hook_event_name: "SessionEnd",
    session_id: "t1-real-session",
    transcript_path: transcript,
    cwd: "/Users/thotaakshay/eclean_workspace/axhy-cognitive-system",
  });
  const r = await runHook({ stdin, outputDir: dir });
  const files = listRetroFiles(dir);
  if (r.code !== 0) return record(1, "normal session-end", false, `exit ${r.code}`);
  if (files.length !== 1) return record(1, "normal session-end", false, `expected 1 file, got ${files.length}`);
  if (r.elapsedMs >= 5000) return record(1, "normal session-end", false, `took ${r.elapsedMs}ms (>= 5000)`);
  const content = readFileSync(join(dir, files[0]), "utf8");
  const fm = parseFrontmatter(content);
  if (!fm) return record(1, "normal session-end", false, "no frontmatter");
  if (fm.status !== "pending-fill") return record(1, "normal session-end", false, `status=${fm.status}`);
  const tcc = parseInt(fm.tool_call_count, 10);
  if (!(tcc > 0)) return record(1, "normal session-end", false, `tool_call_count=${fm.tool_call_count}`);
  record(1, "normal session-end", true, `${r.elapsedMs}ms, tool_calls=${tcc}`);
}

async function test2_wrong_event() {
  const dir = freshOutputDir("t2");
  const stdin = JSON.stringify({ hook_event_name: "SessionStart", session_id: "t2-start" });
  const r = await runHook({ stdin, outputDir: dir });
  const files = listRetroFiles(dir);
  if (r.code !== 0) return record(2, "wrong-event (SessionStart) no-op", false, `exit ${r.code}`);
  if (files.length !== 0) return record(2, "wrong-event (SessionStart) no-op", false, `expected 0 files, got ${files.length}`);
  record(2, "wrong-event (SessionStart) no-op", true);
}

async function test3_missing_transcript() {
  const dir = freshOutputDir("t3");
  const stdin = JSON.stringify({
    hook_event_name: "SessionEnd",
    session_id: "t3-missing",
    transcript_path: "/tmp/definitely-does-not-exist-axhy-trial.jsonl",
    cwd: "/tmp",
  });
  const r = await runHook({ stdin, outputDir: dir });
  const files = listRetroFiles(dir);
  if (r.code !== 0) return record(3, "missing transcript", false, `exit ${r.code}`);
  if (files.length !== 1) return record(3, "missing transcript", false, `expected 1 file, got ${files.length}`);
  const fm = parseFrontmatter(readFileSync(join(dir, files[0]), "utf8"));
  if (!fm) return record(3, "missing transcript", false, "no frontmatter");
  if (fm.transcript_missing !== "true") return record(3, "missing transcript", false, `transcript_missing=${fm.transcript_missing}`);
  if (fm.tool_call_count !== "0") return record(3, "missing transcript", false, `tool_call_count=${fm.tool_call_count}`);
  record(3, "missing transcript", true);
}

async function test4_collision() {
  const dir = freshOutputDir("t4");
  const stdin = JSON.stringify({
    hook_event_name: "SessionEnd",
    session_id: "t4-collide",
    transcript_path: "/tmp/none.jsonl",
    cwd: "/tmp",
  });
  const r1 = await runHook({ stdin, outputDir: dir });
  const r2 = await runHook({ stdin, outputDir: dir });
  const files = listRetroFiles(dir);
  if (r1.code !== 0 || r2.code !== 0) return record(4, "path collision", false, `exits ${r1.code}/${r2.code}`);
  if (files.length !== 2) return record(4, "path collision", false, `expected 2 distinct files, got ${files.length}: ${files.join(", ")}`);
  for (const f of files) {
    const fm = parseFrontmatter(readFileSync(join(dir, f), "utf8"));
    if (!fm || fm.status !== "pending-fill") return record(4, "path collision", false, `bad frontmatter in ${f}`);
  }
  record(4, "path collision", true, `files: ${files.join(", ")}`);
}

async function test5_malformed() {
  const dir = freshOutputDir("t5");
  const stdin = "this is not json {{{ \x00 garbage";
  const r = await runHook({ stdin, outputDir: dir, timeoutMs: 3000 });
  const files = listRetroFiles(dir);
  if (r.code !== 0) return record(5, "malformed stdin", false, `exit ${r.code}`);
  if (r.elapsedMs >= 3000) return record(5, "malformed stdin", false, `took ${r.elapsedMs}ms`);
  if (files.length !== 0) return record(5, "malformed stdin", false, `expected 0 files, got ${files.length}`);
  if (!/malformed input/.test(r.stderr)) return record(5, "malformed stdin", false, "stderr missing 'malformed input'");
  record(5, "malformed stdin", true, `${r.elapsedMs}ms`);
}

async function test6_long_transcript() {
  const dir = freshOutputDir("t6");
  const synthetic = join(dir, "synthetic-10mb.jsonl");
  // Generate ~10MB of JSONL lines with tool_use markers.
  const line = JSON.stringify({ type: "tool_use", name: "Bash", input: { command: "ls" }, padding: "x".repeat(200) }) + "\n";
  const target = 10 * 1024 * 1024;
  const buf = [];
  let size = 0;
  while (size < target) { buf.push(line); size += line.length; }
  writeFileSync(synthetic, buf.join(""));
  const actualSize = statSync(synthetic).size;
  const expectedLines = buf.length;

  const stdin = JSON.stringify({
    hook_event_name: "SessionEnd",
    session_id: "t6-big",
    transcript_path: synthetic,
    cwd: "/tmp",
  });
  const r = await runHook({ stdin, outputDir: dir, timeoutMs: 8000 });
  const files = listRetroFiles(dir);
  if (r.code !== 0) return record(6, "10MB transcript", false, `exit ${r.code}`);
  if (r.elapsedMs >= 5000) return record(6, "10MB transcript", false, `took ${r.elapsedMs}ms (>= 5000)`);
  if (files.length !== 1) return record(6, "10MB transcript", false, `expected 1 file, got ${files.length}`);
  const fm = parseFrontmatter(readFileSync(join(dir, files[0]), "utf8"));
  if (!fm) return record(6, "10MB transcript", false, "no frontmatter");
  const tcc = parseInt(fm.tool_call_count, 10);
  if (tcc !== expectedLines) return record(6, "10MB transcript", false, `tool_call_count=${tcc}, expected ${expectedLines}`);
  record(6, "10MB transcript", true, `size=${actualSize}, ms=${r.elapsedMs}, tcc=${tcc}`);
}

async function test7_double_fire() {
  const dir = freshOutputDir("t7");
  const stdin = JSON.stringify({
    hook_event_name: "SessionEnd",
    session_id: "t7-double",
    transcript_path: "/tmp/none.jsonl",
    cwd: "/tmp",
  });
  // Fire both in parallel without awaiting first.
  const [r1, r2] = await Promise.all([
    runHook({ stdin, outputDir: dir }),
    runHook({ stdin, outputDir: dir }),
  ]);
  const files = listRetroFiles(dir);
  if (r1.code !== 0 || r2.code !== 0) return record(7, "double-fire idempotency", false, `exits ${r1.code}/${r2.code}`);
  if (files.length !== 2) return record(7, "double-fire idempotency", false, `expected 2 distinct files, got ${files.length}`);
  const seen = new Set();
  for (const f of files) {
    const fm = parseFrontmatter(readFileSync(join(dir, f), "utf8"));
    if (!fm || fm.status !== "pending-fill") return record(7, "double-fire idempotency", false, `bad frontmatter in ${f}`);
    seen.add(f);
  }
  if (seen.size !== 2) return record(7, "double-fire idempotency", false, "filenames collided");
  record(7, "double-fire idempotency", true, `files: ${files.join(", ")}`);
}

async function test8_verbose_capture() {
  const dir = freshOutputDir("t8");
  // Synthetic transcript containing extractable signals.
  const synthetic = join(dir, "synthetic-signals.jsonl");
  const lines = [
    JSON.stringify({ type: "tool_use", name: "Bash", input: { command: "git log" } }),
    JSON.stringify({ type: "text", text: "Pushed commit abc1234 to remote." }),
    JSON.stringify({ type: "text", text: "Then commit def5678abc made another change." }),
    JSON.stringify({ type: "text", text: "Switched to branch feat/xyz earlier today." }),
    JSON.stringify({ type: "text", text: "git checkout fix/auth-bug now." }),
    JSON.stringify({ type: "tool_use", name: "Task", input: { description: "subagent dispatch" } }),
    JSON.stringify({ type: "tool_use", name: "Read", input: { file_path: "/tmp/x" } }),
  ].join("\n") + "\n";
  writeFileSync(synthetic, lines);

  const stdin = JSON.stringify({
    hook_event_name: "SessionEnd",
    session_id: "t8-verbose",
    transcript_path: synthetic,
    cwd: "/tmp",
  });
  const r = await runHook({ stdin, outputDir: dir });
  if (r.code !== 0) return record(8, "verbose capture", false, `exit ${r.code}`);
  const files = listRetroFiles(dir);
  if (files.length !== 1) return record(8, "verbose capture", false, `expected 1 file, got ${files.length}`);
  const content = readFileSync(join(dir, files[0]), "utf8");
  const fm = parseFrontmatter(content);
  if (!fm) return record(8, "verbose capture", false, "no frontmatter");

  // Expectations
  const tcc = parseInt(fm.tool_call_count, 10);
  if (!(tcc >= 3)) return record(8, "verbose capture", false, `tool_call_count=${tcc} (expected >=3)`);
  const sub = parseInt(fm.subagent_dispatch_count, 10);
  if (!(sub >= 1)) return record(8, "verbose capture", false, `subagent_dispatch_count=${sub}`);
  // commits_mentioned should include abc1234 and def5678abc (substring-startswith)
  if (!/abc1234/.test(fm.commits_mentioned)) return record(8, "verbose capture", false, `commits missing abc1234: ${fm.commits_mentioned}`);
  if (!/def5678abc/.test(fm.commits_mentioned)) return record(8, "verbose capture", false, `commits missing def5678abc: ${fm.commits_mentioned}`);
  // branches: feat/xyz, fix/auth-bug
  if (!/feat\/xyz/.test(fm.branches_touched)) return record(8, "verbose capture", false, `branches missing feat/xyz: ${fm.branches_touched}`);
  if (!/fix\/auth-bug/.test(fm.branches_touched)) return record(8, "verbose capture", false, `branches missing fix/auth-bug: ${fm.branches_touched}`);
  // Mechanical capture section must mention the counts.
  if (!/Tool calls observed: \d+/.test(content)) return record(8, "verbose capture", false, "missing 'Tool calls observed' line");
  if (!/Commits mentioned/.test(content)) return record(8, "verbose capture", false, "missing 'Commits mentioned' line");
  record(8, "verbose capture", true, `tcc=${tcc}, sub=${sub}`);
}

async function main() {
  if (!existsSync(HOOK_PATH)) {
    console.log(`HOOK MISSING: ${HOOK_PATH}`);
    process.exit(1);
  }
  mkdirSync(OUTPUT_BASE, { recursive: true });
  console.log(`hook: ${HOOK_PATH}`);
  console.log(`output base: ${OUTPUT_BASE}`);
  console.log("");

  await test1_normal();
  await test2_wrong_event();
  await test3_missing_transcript();
  await test4_collision();
  await test5_malformed();
  await test6_long_transcript();
  await test7_double_fire();
  await test8_verbose_capture();

  const passes = results.filter((r) => r.pass).length;
  const fails = results.length - passes;
  console.log("");
  console.log(`RESULT: ${passes}/8 PASS, ${fails}/8 FAIL`);
  process.exit(fails === 0 ? 0 : 1);
}

main().catch((e) => {
  console.log(`UNCAUGHT: ${e.message}`);
  console.log(e.stack);
  process.exit(2);
});
