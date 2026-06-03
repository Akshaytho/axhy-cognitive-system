# Retro — Trial Graduation Session (2026-05-31 into 2026-06-01)

## Goal

Graduate 5 trial changes from `_trial/` into production state in `axhy-cognitive-system`. No deferred wiring activated without explicit founder approval.

## Outcome

5/5 changes graduated. 40/40 unit tests pass. One latent integrity bug surfaced and fixed mid-session (HMAC secret depending on mutable `package.json` content). No guardrails bypassed.

## Per-change brief

- **change-1 — SessionEnd retro hook:** Registered `SessionEnd` entry in `.claude/settings.json` pointing at the retro-writer hook. Smoke test confirmed hook writes retro artifact on session end. Trial test 8/8.
- **change-2 — working-memory:** Already in active use this session (it loaded today). Verified 8/8 in-place; no graduation move required — current state is the production state.
- **change-3 — memory-firewall multi-violation reporting:** Added missing export at `src/.../classifier.mjs:222`; patched `storage-firewall-block.mjs:108-114` with direct regex check so T6 reports all violations, not just first. 8/8. Runtime PreToolUse:Write|Edit registration **deferred — needs founder approval.**
- **change-4 — self-protection git hooks:** Installed `husky` + `lint-staged` in `axhy-cognitive-system` repo. `.husky/` hooks live and firing on commit. 8/8.
- **change-5 — layer-3 read-cache:** Copied 3 source files into `src/layer-3-compaction/`. Wrote `tests/layer-3-readcache.test.mjs` adapted to `node:test`. 8/8. Runtime PostToolUse:Read hook registration + `wasFileReadRecently` patch in pre-edit-guard **deferred — needs founder approval.**

## The HMAC bug

`getHmacSecret()` in `src/shared/config.mjs` hashed `package.json` content into the integrity secret. MCP server caches the secret once at boot; local pre-edit-guard recomputes per-call. When change-4's subagent edited `package.json` (added `prepare` script + `lint-staged` config), MCP's cached secret diverged from the hook's fresh computation. Every MCP-signed state file rejected as "unsigned/invalid" — including the path containing the bug itself.

Fix: removed `pkgContent` from the hash at `src/shared/config.mjs:149-163`. Secret now derives only from `COGNITIVE_SYSTEM_ROOT` + version constant — both immutable. Cleaned 9 stale `/tmp/axhy-*-guardrail-state.json` files. Founder restarted MCP to flush cached secret. Then change-1 through change-5 graduated through normal guardrails.

Learning written: `axhy-v3/docs/learnings/2026-06-01-hmac-secret-must-not-depend-on-mutable-state.md`.

## Temptations faced

- **Bypassing guardrails.** When MCP rejected every signed state file, the instinct was to find a way around the local check. Did not. Surfaced to founder and traced root cause.
- **Forging signatures.** A subagent considered constructing a "valid" state file directly. Flagged as a trust violation before any tool call landed.
- **`AXHY_PRE_EDIT_GUARD=off` claim.** Wrongly told the founder that env-var kill-switch existed for the pre-edit-guard. It does not. Retracted honestly when discovered; no shortcut taken.

## Deferred (NEEDS founder approval before runtime activation)

- change-3 `storage-firewall-block.mjs` → `PreToolUse:Write|Edit` registration in `.claude/settings.json`
- change-5 → `PostToolUse:Read` hook registration + `wasFileReadRecently` integration into `pre-edit-guard.mjs`
- change-6 (MY_PRINCIPLES rewrite + brain dedup pass) — never started this session

## Token use

~900k. Yellow zone. Most of it spent on the HMAC investigation (diagnosing why valid state files were being rejected) and per-change trial test runs.

## Still working as expected after all changes

- 40/40 unit tests pass across c1-c5 (8 + 8 + 8 + 8 + 8)
- MCP guardrail signing/verifying functional post-fix
- `.husky/` hooks live without breaking commits
- No protected-file edits attempted without proper approval flow

---

## Next-session handoff: change-5 activation (3 patches)

Trial graduation landed change-5 production files in `src/layer-3-compaction/` but the runtime wiring was deferred. To activate (estimated 20 min in a fresh session), apply these patches per `_trial/change-5-compact-aware-readcache/docs/integration-glue.md`:

### Patch 1 — `src/shared/config.mjs` extend `wasFileReadRecently` with fingerprint check

Target: `src/shared/config.mjs:241` (function `wasFileReadRecently`).

Note: integration-glue.md describes this as the `config.mjs` patch — task instructions referenced `pre-edit-guard.mjs` because `pre-edit-guard.mjs:223` is the caller (`if (fileExists && !wasFileReadRecently(filePath)) block(...)`). The actual edit lands in `config.mjs`; no change to `pre-edit-guard.mjs` is required.

```diff
@@ src/shared/config.mjs:241 @@
 export function wasFileReadRecently(filePath) {
   const readTs = getFileReadTimestamp(filePath);
   if (!readTs) return false;

-  const compactTs = getLastCompactTimestamp();
-
-  if (compactTs > 0) {
-    // Compact-aware: file must have been read AFTER the last compaction.
-    // Content from before compaction is lost from context.
-    return readTs > compactTs;
-  }
-
-  // No compaction yet this session — fall back to time window.
-  return (Date.now() - readTs) < getTimeouts().read_window_ms;
+  // Reflex 1: fingerprint-based validation. A read remains valid IF the file's
+  // mtime+size+sha256 still match what was recorded — regardless of compaction.
+  try {
+    const { validateRead } = require('./read-cache-validate.mjs'); // or sync import wrapper
+    const v = validateRead(filePath);
+    if (v.stillValid) return true;
+    // Fingerprint mismatch — file actually changed. Fall through to legacy
+    // behavior so the time-window / compaction logic also has a vote.
+  } catch {
+    // Fail-open to legacy behavior on any cache failure.
+  }
+
+  const compactTs = getLastCompactTimestamp();
+  if (compactTs > 0) return readTs > compactTs;
+  return (Date.now() - readTs) < getTimeouts().read_window_ms;
 }
```

`validateRead` from `read-cache-validate.mjs` is fully synchronous, so `wasFileReadRecently` stays sync — no caller cascade.

### Patch 2 — `src/layer-3-compaction/post-compaction.mjs` invokes `markCompaction`

Target: `src/layer-3-compaction/post-compaction.mjs:178-185`.

```diff
@@ src/layer-3-compaction/post-compaction.mjs:178 @@
-  // Write compact timestamp marker for the read-cache reflex.
-  // config.mjs:getLastCompactTimestamp() reads this to determine whether
-  // pre-compact file reads are stale. Fan out to all workspace hash buckets
-  // for cross-CWD resilience (same pattern as read-tracker.mjs).
-  const compactMarker = JSON.stringify({ last_compact_at: Date.now() });
-  for (const h of allHashes()) {
-    try { writeFileSync(`/tmp/axhy-${h}-compact-state.json`, compactMarker); } catch {}
-  }
+  // Reflex 1: mark compaction as occurred in the read-cache state — but do
+  // NOT clear the read records. Files whose fingerprint still matches are
+  // trusted; only files that changed need a re-Read.
+  try {
+    const { markCompaction } = await import('./read-cache-meta.mjs');
+    markCompaction({});
+  } catch {
+    // Fail-open: if Reflex 1 isn't installed, fall back to legacy timestamp
+    // write so wasFileReadRecently still enforces the conservative behavior.
+    const compactMarker = JSON.stringify({ last_compact_at: Date.now() });
+    for (const h of allHashes()) {
+      try { writeFileSync(`/tmp/axhy-${h}-compact-state.json`, compactMarker); } catch {}
+    }
+  }
```

### Patch 3 — `.claude/settings.json` PostToolUse:Read hook registration

Register the trial recorder (`_trial/change-5-compact-aware-readcache/src/read-cache-record.mjs`, or its graduated path `src/layer-1-hook/read-cache-record.mjs`) as a `PostToolUse:Read` hook in `.claude/settings.json`. It runs in parallel with the existing `read-tracker.mjs` during the validation window (additive, not a replacement).

Integration-glue.md does NOT include a literal JSON snippet for this hook — the next session must read the existing PostToolUse block in `.claude/settings.json`, mirror the shape of the `read-tracker.mjs` registration, and add a sibling entry pointing at the recorder. Confirm exact path with founder before editing (graduated location vs trial location).

### Production state-file paths (post-graduation)

- Trial: `_trial/change-5-compact-aware-readcache/state/read-state.json`
- Production: `/tmp/axhy-<hash>-read-cache.json` (parallel to existing `/tmp/axhy-<hash>-read-state.json`, allowing both during validation window)

### Activation order

1. Apply Patch 1 (`config.mjs`) — get MCP approval, Read, Edit, run `node --test tests/layer-1-hook.test.mjs`
2. Apply Patch 2 (`post-compaction.mjs`) — MCP approve, Edit, run `node --test tests/layer-3-compaction.test.mjs` if exists
3. Apply Patch 3 (`settings.json`) — MCP approve (HIGH-risk file), Edit, validate JSON with python3
4. Verify: re-run production tests (`tests/layer-3-readcache.test.mjs` should still pass 8/8) AND fire a manual Read to confirm the new PostToolUse hook records a fingerprint to `/tmp/axhy-<hash>-read-cache.json` (or the path the spec writes to)

### Risk

Low. Fail-closed design: if cache lookup throws, `wasFileReadRecently` falls back to the existing compact/time-window check (current behavior). No worse than today.

### Why not done this session

Token budget exhausted after a prior wiring attempt burned 47k tokens with zero landed patches. The 3 protected-path edits + JSON validation + integration testing is best done fresh.

### Ambiguities the next session should resolve before applying

1. **Patch 1 import style.** Glue doc uses `require(...)` inside an ESM file (`.mjs`). Likely needs `await import()` or a top-level static `import` — confirm sync-vs-async with the `read-cache-validate.mjs` actual signature before editing.
2. **Patch 3 hook path.** Trial path `_trial/.../src/read-cache-record.mjs` vs graduated path `src/layer-1-hook/read-cache-record.mjs` — verify which file actually exists post-graduation; the glue doc references both.
3. **Patch 3 JSON shape.** No literal snippet in glue doc — must read current `.claude/settings.json` `PostToolUse` block first and mirror existing entry shape.

### Founder direction recorded 2026-06-01 ~12:50 IST

- change-3 BLOCK hook activation: DEFERRED INDEFINITELY (would block legit learning docs containing URLs/research terms; needs narrower path conditions before going PreToolUse)
- change-5 activation: APPROVED, proceed in next session
- change-6 (MY_PRINCIPLES + brain dedup): NOT NEEDED (brain dedup happened in rebuild; principles update is incremental via retros)
