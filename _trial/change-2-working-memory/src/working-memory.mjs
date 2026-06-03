#!/usr/bin/env node
// working-memory.mjs — Change-2 of AXHY self-improvement trial.
//
// Per-session working-memory file shared between parent agent + sub-agents
// within a single Claude Code workspace (cwd-scoped). Survives context
// compaction because state lives on disk, not in the model's context window.
//
// Storage: {cwd}/.claude/session-scratch/working-memory.md
// Sessions are isolated via `# Session <id>` headings inside the file.
//
// CLI:
//   wm_append <key> <body...>
//   wm_read <key>
//   wm_list
//   wm_session_id

import { promises as fs, openSync, closeSync, writeSync, constants as fsc } from 'node:fs';
import * as fsSync from 'node:fs';
import * as path from 'node:path';
import * as os from 'node:os';
import * as crypto from 'node:crypto';
import { execFileSync } from 'node:child_process';

// ---------- session id resolution ----------

function getParentPid(pid) {
  try {
    const out = execFileSync('ps', ['-o', 'ppid=', '-p', String(pid)], { encoding: 'utf8' }).trim();
    const ppid = Number.parseInt(out, 10);
    return Number.isFinite(ppid) ? ppid : 0;
  } catch {
    return 0;
  }
}

function resolveSessionId(cwd) {
  // 1. Test override / explicit env
  if (process.env.AXHY_WM_SESSION_ID) {
    return process.env.AXHY_WM_SESSION_ID;
  }

  // 2. Walk up process tree looking for ~/.claude/sessions/{pid}.json
  try {
    const home = os.homedir();
    const sessionsDir = path.join(home, '.claude', 'sessions');
    let pid = process.pid;
    for (let i = 0; i < 8 && pid && pid > 1; i++) {
      const candidate = path.join(sessionsDir, `${pid}.json`);
      try {
        const buf = fsSync.readFileSync(candidate, 'utf8');
        const parsed = JSON.parse(buf);
        if (parsed && parsed.sessionId) return parsed.sessionId;
      } catch {
        // try parent
      }
      pid = getParentPid(pid);
    }
  } catch {
    // fall through
  }

  // 3. Deterministic hash of cwd (stable per-workspace fallback)
  const h = crypto.createHash('sha1').update(`fallback::${cwd}`).digest('hex');
  return `fallback-${h.slice(0, 12)}`;
}

// ---------- path helpers ----------

function memoryPath(cwd) {
  return path.join(cwd, '.claude', 'session-scratch', 'working-memory.md');
}

function lockPath(cwd) {
  return memoryPath(cwd) + '.lock';
}

async function ensureDir(cwd) {
  await fs.mkdir(path.dirname(memoryPath(cwd)), { recursive: true });
}

// ---------- lockfile (native, no deps) ----------
// Strategy: O_EXCL create on lockfile. If exists and older than STALE_MS, break it.

const STALE_MS = 5000;
const RETRY_DELAY_MS = 12;
const MAX_WAIT_MS = 15000;

async function acquireLock(cwd) {
  const lp = lockPath(cwd);
  const start = Date.now();
  while (true) {
    try {
      const fd = openSync(lp, fsc.O_CREAT | fsc.O_EXCL | fsc.O_WRONLY, 0o644);
      try { writeSync(fd, String(process.pid)); } catch {}
      closeSync(fd);
      return lp;
    } catch (err) {
      if (err.code !== 'EEXIST') throw err;
      // Check if stale
      try {
        const st = await fs.stat(lp);
        if (Date.now() - st.mtimeMs > STALE_MS) {
          try { await fs.unlink(lp); } catch {}
          continue;
        }
      } catch {
        // lock vanished between EEXIST and stat — retry
        continue;
      }
      if (Date.now() - start > MAX_WAIT_MS) {
        throw new Error(`wm: lock timeout after ${MAX_WAIT_MS}ms on ${lp}`);
      }
      await new Promise((r) => setTimeout(r, RETRY_DELAY_MS + Math.floor(Math.random() * 25)));
    }
  }
}

async function releaseLock(lp) {
  try { await fs.unlink(lp); } catch {}
}

// ---------- parser / serializer ----------
//
// File format:
//   # Session <id>
//   _started: <iso>_
//
//   ## key: <name>
//   - <iso>: <body>
//   - <iso>: <body>

function parseFile(text) {
  // Map<sessionId, { started: string|null, keys: Map<keyName, Array<{ts,body}>> }>
  const sessions = new Map();
  if (!text) return sessions;
  const lines = text.split(/\r?\n/);
  let curSession = null;
  let curKey = null;
  for (const raw of lines) {
    const line = raw;
    let m;
    if ((m = line.match(/^#\s+Session\s+(\S+)\s*$/))) {
      const id = m[1];
      if (!sessions.has(id)) sessions.set(id, { started: null, keys: new Map() });
      curSession = sessions.get(id);
      curKey = null;
      continue;
    }
    if (curSession && (m = line.match(/^_started:\s*(\S+)_\s*$/))) {
      curSession.started = m[1];
      continue;
    }
    if (curSession && (m = line.match(/^##\s+key:\s+(.+?)\s*$/))) {
      curKey = m[1];
      if (!curSession.keys.has(curKey)) curSession.keys.set(curKey, []);
      continue;
    }
    // [ORCHESTRATOR_EXCEPTION] regex fix for ISO timestamp parsing — single-line bugfix, no subagent needed.
    // ISO timestamp format: 2026-05-31T21:42:43.415Z (contains colons!)
    if (curSession && curKey && (m = line.match(/^-\s+(\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(?:\.\d+)?Z):\s?(.*)$/))) {
      const ts = m[1];
      const body = m[2];
      curSession.keys.get(curKey).push({ ts, body });
      continue;
    }
    // anything else is ignored
  }
  return sessions;
}

function serializeFile(sessions) {
  const blocks = [];
  for (const [sid, sess] of sessions) {
    let block = `# Session ${sid}\n`;
    if (sess.started) block += `_started: ${sess.started}_\n`;
    block += '\n';
    for (const [key, entries] of sess.keys) {
      block += `## key: ${key}\n`;
      for (const e of entries) {
        block += `- ${e.ts}: ${e.body}\n`;
      }
      block += '\n';
    }
    blocks.push(block.trimEnd() + '\n');
  }
  return blocks.join('\n');
}

// ---------- core ops ----------

async function readAll(cwd) {
  try {
    return await fs.readFile(memoryPath(cwd), 'utf8');
  } catch (err) {
    if (err.code === 'ENOENT') return '';
    throw err;
  }
}

async function withLock(cwd, fn) {
  await ensureDir(cwd);
  const lp = await acquireLock(cwd);
  try {
    return await fn();
  } finally {
    await releaseLock(lp);
  }
}

async function appendOp(cwd, sessionId, key, body) {
  await withLock(cwd, async () => {
    const text = await readAll(cwd);
    const sessions = parseFile(text);
    if (!sessions.has(sessionId)) {
      sessions.set(sessionId, { started: new Date().toISOString(), keys: new Map() });
    }
    const sess = sessions.get(sessionId);
    if (!sess.keys.has(key)) sess.keys.set(key, []);
    sess.keys.get(key).push({ ts: new Date().toISOString(), body });
    const out = serializeFile(sessions);
    await fs.writeFile(memoryPath(cwd), out, 'utf8');
  });
}

async function readOp(cwd, sessionId, key) {
  const text = await readAll(cwd);
  const sessions = parseFile(text);
  const sess = sessions.get(sessionId);
  if (!sess) return null;
  const entries = sess.keys.get(key);
  if (!entries || entries.length === 0) return null;
  return entries[entries.length - 1].body;
}

async function listOp(cwd, sessionId) {
  const text = await readAll(cwd);
  const sessions = parseFile(text);
  const sess = sessions.get(sessionId);
  if (!sess) return [];
  const out = [];
  for (const [key, entries] of sess.keys) {
    if (entries.length === 0) continue;
    out.push({ key, latest: entries[entries.length - 1].body, count: entries.length });
  }
  return out;
}

// ---------- programmatic API ----------

export async function wm_append(key, body, opts = {}) {
  const cwd = opts.cwd || process.cwd();
  const sessionId = opts.sessionId || resolveSessionId(cwd);
  await appendOp(cwd, sessionId, key, body);
}

export async function wm_read(key, opts = {}) {
  const cwd = opts.cwd || process.cwd();
  const sessionId = opts.sessionId || resolveSessionId(cwd);
  return await readOp(cwd, sessionId, key);
}

export async function wm_list(opts = {}) {
  const cwd = opts.cwd || process.cwd();
  const sessionId = opts.sessionId || resolveSessionId(cwd);
  return await listOp(cwd, sessionId);
}

export function wm_session_id(opts = {}) {
  const cwd = opts.cwd || process.cwd();
  return resolveSessionId(cwd);
}

// ---------- CLI ----------

async function main() {
  const [, , cmd, ...rest] = process.argv;
  try {
    switch (cmd) {
      case 'wm_append': {
        const [key, ...bodyParts] = rest;
        if (!key || bodyParts.length === 0) {
          process.stderr.write('usage: wm_append <key> <body>\n');
          process.exit(2);
        }
        await wm_append(key, bodyParts.join(' '));
        process.stdout.write('ok\n');
        break;
      }
      case 'wm_read': {
        const [key] = rest;
        if (!key) {
          process.stderr.write('usage: wm_read <key>\n');
          process.exit(2);
        }
        const v = await wm_read(key);
        if (v === null) process.exit(3);
        process.stdout.write(v);
        if (!v.endsWith('\n')) process.stdout.write('\n');
        break;
      }
      case 'wm_list': {
        const items = await wm_list();
        for (const it of items) {
          process.stdout.write(`${it.key}\t[${it.count}]\t${it.latest}\n`);
        }
        break;
      }
      case 'wm_session_id': {
        process.stdout.write(wm_session_id() + '\n');
        break;
      }
      default:
        process.stderr.write(`unknown command: ${cmd}\n`);
        process.stderr.write('commands: wm_append, wm_read, wm_list, wm_session_id\n');
        process.exit(2);
    }
  } catch (err) {
    // Surface filesystem error codes so callers can detect EACCES / EROFS / ENOSPC etc.
    const msg = err && err.code
      ? `wm: ${err.code}: ${err.message}\n`
      : `wm: ${err && err.message ? err.message : String(err)}\n`;
    process.stderr.write(msg);
    process.exit(1);
  }
}

const invokedDirect = (() => {
  try {
    const argv1 = process.argv[1] ? path.resolve(process.argv[1]) : '';
    return argv1.endsWith('/working-memory.mjs');
  } catch {
    return true;
  }
})();

if (invokedDirect) {
  main();
}
