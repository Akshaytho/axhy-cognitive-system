<!-- [ORCHESTRATOR_EXCEPTION] sub-agent for trial slice -->
# Reflex 1 — Production wiring path

This document is **NOT** an applied patch. It describes how the trial modules in
`_trial/change-5-compact-aware-readcache/src/` would integrate into the real
hook tree at graduation, after the 5-session validation criteria are satisfied.

## The current bug in three numbers

| File | Line | Behavior |
|---|---|---|
| `src/layer-1-hook/pre-edit-guard.mjs` | 223 | `if (fileExists && !wasFileReadRecently(filePath)) block(...)` |
| `src/shared/config.mjs` | 247-251 | If `compactTs > 0`, returns `readTs > compactTs` — every read older than the last compaction is treated stale, regardless of whether the file changed |
| `src/layer-3-compaction/post-compaction.mjs` | 178-185 | Writes `last_compact_at: Date.now()` to `/tmp/axhy-*-compact-state.json` — this is the timestamp that invalidates every prior read |

The brain chunk `id=6ae353e8` (titled "Reflex 1: Compact-aware read-cache") claims
this is "compact-aware" because reads after compaction are trusted. In practice
the claim is half-true: it is compact-aware in the trivial sense (it knows a
compaction happened) but NOT change-aware (it cannot tell the difference
between a file that changed and one that did not).

## Graduation patch (text-only diff — do NOT apply)

### Patch 1: `src/shared/config.mjs` — extend `wasFileReadRecently` with fingerprint check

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

`validateRead` from `read-cache-validate.mjs` is fully synchronous today, so
the patch keeps `wasFileReadRecently` sync — no caller cascade.

### Patch 2: `src/layer-3-compaction/post-compaction.mjs` — replace timestamp-write with mark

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

### Patch 3: `.claude/settings.json` — register `read-cache-record` as PostToolUse:Read

The trial recorder (`_trial/.../src/read-cache-record.mjs`) needs to be wired
as a PostToolUse:Read hook in `.claude/settings.json` so it fires on every
Read. At graduation it moves to `src/layer-1-hook/read-cache-record.mjs` and
runs in parallel with the existing `read-tracker.mjs` (or replaces it once
the fingerprint cache is trusted as the primary).

## Production state-file paths (post-graduation)

- Trial: `_trial/change-5-compact-aware-readcache/state/read-state.json`
- Production: `/tmp/axhy-<hash>-read-cache.json` (parallel to existing
  `/tmp/axhy-<hash>-read-state.json`, allowing both to run side-by-side
  during the validation window)

## 5-session validation criteria

Before graduating to production:

1. **Session 1 — observation only.** Install recorder + validator as side-car.
   Existing `wasFileReadRecently` continues to drive blocks. Log validator
   verdicts to a side log; compare validator-says-valid vs guard-says-blocked.
   Acceptance: <5% disagreement; every disagreement is benign (file truly
   changed but validator missed it = bug, must fix).
2. **Session 2 — shadow blocks.** Switch validator to *block* on mismatch
   (in shadow). Run a normal coding session. Acceptance: zero false positives
   (no blocking an edit on a file that has NOT changed).
3. **Session 3 — hot-swap.** Apply Patch 1 above. Run a real feature slice.
   Acceptance: at least one post-compaction edit succeeds without forced
   re-Read on an unchanged file, AND at least one edit is correctly blocked
   when the file actually changed.
4. **Session 4 — multi-compaction.** Force two compactions in one session.
   Acceptance: both compactions preserve unchanged reads; both correctly
   re-demand reads for changed files.
5. **Session 5 — adversarial.** Manually corrupt the state file mid-session.
   Acceptance: pre-edit-guard falls back to forced re-Read, never crashes,
   never grants an edit on stale state.

If all 5 pass, brain chunk `6ae353e8` can be updated from "claimed shipped"
to "actually shipped" with a citation to this validation run.

## Independence from other trials

- **Change-4 (git hook wrapper):** independent. Change-4 commits trial work
  to a self-protection branch; Change-5 is trial work itself. They compose
  but neither requires the other.
- **Other layer-1 hooks:** `read-tracker.mjs` keeps running. The recorder is
  additive, not a replacement, for the validation window.
