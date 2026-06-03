#!/usr/bin/env node
// session-end-retro.mjs
// Mechanical SessionEnd hook for AXHY cognitive system.
//
// Contract:
//   - Reads Claude Code hook JSON payload from stdin.
//   - Writes a stub retro markdown file (status: pending-fill) to:
//     _trial/change-1-session-retro-hook/_test/retros-output/auto-{date}-{session-id}.md
//   - Does NOT author thoughtful retro content (cannot honestly).
//     Next session boot reads pending-fill stubs and fills them.
//
// Safety guarantees:
//   - Wrapped in try/catch. Always exits 0 (never blocks session shutdown).
//   - Hard timeout of 5s via setTimeout safety net.
//   - Streams the transcript file (does not buffer 10MB+ files).
//   - Collision-safe filenames (microsecond + counter suffix).
//   - Silently no-ops when input is malformed or wrong event type.

import { existsSync, mkdirSync, writeFileSync, createReadStream } from "node:fs";
import { createInterface } from "node:readline";
import { dirname, resolve, join } from "node:path";
import { fileURLToPath } from "node:url";
import { hrtime } from "node:process";

const HOOK_NAME = "session-end-retro";
const HARD_TIMEOUT_MS = 5000;

// Safety net — even if everything else hangs, exit clean within 5s.
const killer = setTimeout(() => {
  process.stderr.write(`[${HOOK_NAME}] hard timeout reached, exiting 0\n`);
  process.exit(0);
}, HARD_TIMEOUT_MS);
killer.unref();

const __dirname = dirname(fileURLToPath(import.meta.url));
const TRIAL_ROOT = resolve(__dirname, "..");
const OUTPUT_DIR = process.env.AXHY_RETRO_OUTPUT_DIR
  ? resolve(process.env.AXHY_RETRO_OUTPUT_DIR)
  : join(TRIAL_ROOT, "_test", "retros-output");

function logErr(msg) {
  process.stderr.write(`[${HOOK_NAME}] ${msg}\n`);
}

async function readStdin() {
  return new Promise((resolveP) => {
    let buf = "";
    let resolved = false;
    const finish = () => {
      if (resolved) return;
      resolved = true;
      resolveP(buf);
    };
    if (process.stdin.isTTY) {
      finish();
      return;
    }
    process.stdin.setEncoding("utf8");
    process.stdin.on("data", (chunk) => {
      buf += chunk;
    });
    process.stdin.on("end", finish);
    process.stdin.on("error", finish);
    setTimeout(finish, 2000).unref();
  });
}

function pad(n) {
  return n.toString().padStart(2, "0");
}

function nowParts() {
  const d = new Date();
  return {
    date: `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`,
    time: `${pad(d.getHours())}:${pad(d.getMinutes())}:${pad(d.getSeconds())}`,
  };
}

// Heuristic: refuse to write a stub on non-SessionEnd inputs.
function isWrongEvent(payload) {
  if (!payload || typeof payload !== "object") return true;
  const evt = (payload.event || payload.hook_event_name || "").toString();
  if (evt) {
    if (/sessionend|session_end/i.test(evt)) return false;
    // Anything else with an explicit event marker — wrong event.
    return true;
  }
  // No event marker. Require at least one of session_id / transcript_path / cwd.
  if (!payload.session_id && !payload.sessionId && !payload.transcript_path && !payload.transcriptPath && !payload.cwd) {
    return true;
  }
  return false;
}

// Stream a JSONL transcript and extract mechanical signals.
async function extractTranscriptSignals(transcriptPath) {
  const signals = {
    transcript_exists: false,
    transcript_missing: false,
    tool_call_count: 0,
    subagent_dispatch_count: 0,
    commits_mentioned: [],
    branches_touched: [],
    line_count: 0,
  };
  if (!transcriptPath || typeof transcriptPath !== "string") {
    signals.transcript_missing = true;
    return signals;
  }
  if (!existsSync(transcriptPath)) {
    signals.transcript_missing = true;
    return signals;
  }
  signals.transcript_exists = true;

  const commitSet = new Set();
  const branchSet = new Set();
  const commitRe = /\bcommit\s+([0-9a-f]{7,40})\b/gi;
  const branchRe = /\b(?:branch|checkout|switch)\s+([A-Za-z0-9._\/-]+)/gi;

  await new Promise((res) => {
    const stream = createReadStream(transcriptPath, { encoding: "utf8" });
    const rl = createInterface({ input: stream, crlfDelay: Infinity });
    let done = false;
    const finish = () => {
      if (done) return;
      done = true;
      try { rl.close(); } catch {}
      try { stream.destroy(); } catch {}
      res();
    };
    rl.on("line", (line) => {
      signals.line_count += 1;
      if (line.includes("tool_use") || line.includes('"type":"tool_use"')) {
        signals.tool_call_count += 1;
      }
      if (line.includes('"name":"Task"') || (line.includes("Task") && (line.includes("subagent") || line.includes("sub-agent")))) {
        signals.subagent_dispatch_count += 1;
      }
      let m;
      commitRe.lastIndex = 0;
      while ((m = commitRe.exec(line)) !== null) {
        commitSet.add(m[1].toLowerCase());
      }
      branchRe.lastIndex = 0;
      while ((m = branchRe.exec(line)) !== null) {
        const cand = m[1];
        if (cand.length <= 80 && !cand.startsWith("/") && !cand.endsWith(".")) {
          branchSet.add(cand);
        }
      }
    });
    rl.on("close", finish);
    rl.on("error", (e) => {
      logErr(`transcript read error: ${e.message}`);
      finish();
    });
    stream.on("error", (e) => {
      logErr(`transcript stream error: ${e.message}`);
      finish();
    });
    setTimeout(finish, 4000).unref();
  });

  signals.commits_mentioned = Array.from(commitSet).slice(0, 50);
  signals.branches_touched = Array.from(branchSet).slice(0, 50);
  return signals;
}

function yamlList(arr) {
  if (!arr || arr.length === 0) return "[]";
  return "[" + arr.map((x) => JSON.stringify(x)).join(", ") + "]";
}

function renderStub({ parts, sessionId, transcriptPath, cwd, signals }) {
  const frontmatter = [
    "---",
    "type: auto-retro-stub",
    `date: ${parts.date}`,
    `time: ${parts.time}`,
    `session_id: ${sessionId}`,
    "status: pending-fill",
    `transcript_path: ${transcriptPath || ""}`,
    `transcript_missing: ${signals.transcript_missing ? "true" : "false"}`,
    `tool_call_count: ${signals.tool_call_count}`,
    `subagent_dispatch_count: ${signals.subagent_dispatch_count}`,
    `commits_mentioned: ${yamlList(signals.commits_mentioned)}`,
    `branches_touched: ${yamlList(signals.branches_touched)}`,
    `cwd: ${cwd || ""}`,
    "needs_human_or_ai_fill: true",
    "---",
    "",
  ].join("\n");

  const body = [
    `# Auto Retro Stub — ${parts.date} ${parts.time}`,
    "",
    "## Mechanical capture (filled by hook)",
    "",
    `- Session ID: \`${sessionId}\``,
    `- Transcript: \`${transcriptPath || "(none)"}\`${signals.transcript_missing ? " — **missing**" : ""}`,
    `- Transcript line count: ${signals.line_count}`,
    `- Tool calls observed: ${signals.tool_call_count}`,
    `- Sub-agent dispatches observed: ${signals.subagent_dispatch_count}`,
    `- Commits mentioned (${signals.commits_mentioned.length}): ${signals.commits_mentioned.length ? signals.commits_mentioned.join(", ") : "(none)"}`,
    `- Branches touched (${signals.branches_touched.length}): ${signals.branches_touched.length ? signals.branches_touched.join(", ") : "(none)"}`,
    `- CWD: \`${cwd || "(unknown)"}\``,
    "",
    "## Reflection (to be filled in next session)",
    "",
    "- Temptations hit:",
    "- Rationalizations attempted:",
    "- Guardrails that bit:",
    "- False friction:",
    "- Real learnings:",
    "- Candidate principle updates:",
    "- Candidate failure-fingerprint entries:",
    "",
  ].join("\n");

  return frontmatter + body;
}

function pickCollisionSafePath(baseDir, dateStr, sessionId) {
  const [s, ns] = hrtime();
  const microSuffix = `${s}-${ns}`;
  let candidate = join(baseDir, `auto-${dateStr}-${sessionId}.md`);
  if (!existsSync(candidate)) return candidate;
  candidate = join(baseDir, `auto-${dateStr}-${sessionId}-${microSuffix}.md`);
  if (!existsSync(candidate)) return candidate;
  let i = 2;
  while (i < 1000) {
    const c = join(baseDir, `auto-${dateStr}-${sessionId}-${i}.md`);
    if (!existsSync(c)) return c;
    i += 1;
  }
  return candidate;
}

async function main() {
  let raw = "";
  try {
    raw = await readStdin();
  } catch (e) {
    logErr(`stdin read failure: ${e.message}`);
    return 0;
  }

  if (!raw || !raw.trim()) {
    logErr("no stdin input — no-op");
    return 0;
  }

  let payload;
  try {
    payload = JSON.parse(raw);
  } catch (e) {
    logErr(`malformed input: ${e.message}`);
    return 0;
  }

  if (isWrongEvent(payload)) {
    logErr("wrong event type or empty payload — no-op");
    return 0;
  }

  const sessionId =
    (payload.session_id && String(payload.session_id)) ||
    (payload.sessionId && String(payload.sessionId)) ||
    `pid-${process.pid}`;
  const transcriptPath = payload.transcript_path || payload.transcriptPath || "";
  const cwd = payload.cwd || payload.workingDirectory || "";

  const parts = nowParts();
  const signals = await extractTranscriptSignals(transcriptPath);

  try {
    mkdirSync(OUTPUT_DIR, { recursive: true });
  } catch (e) {
    logErr(`mkdir failed: ${e.message}`);
    return 0;
  }

  const outPath = pickCollisionSafePath(OUTPUT_DIR, parts.date, sessionId);
  const content = renderStub({ parts, sessionId, transcriptPath, cwd, signals });

  try {
    writeFileSync(outPath, content, { encoding: "utf8", flag: "wx" });
  } catch (e) {
    try {
      const [s, ns] = hrtime();
      const fallback = outPath.replace(/\.md$/, `-${s}-${ns}.md`);
      writeFileSync(fallback, content, { encoding: "utf8", flag: "wx" });
      logErr(`wrote ${fallback}`);
      return 0;
    } catch (e2) {
      logErr(`write failed: ${e2.message}`);
      return 0;
    }
  }

  logErr(`wrote ${outPath}`);
  return 0;
}

main()
  .then((code) => {
    clearTimeout(killer);
    process.exit(code || 0);
  })
  .catch((e) => {
    logErr(`uncaught: ${e.message}`);
    clearTimeout(killer);
    process.exit(0);
  });
