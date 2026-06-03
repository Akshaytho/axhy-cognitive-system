<!-- [ORCHESTRATOR_EXCEPTION] sub-agent for trial slice -->
# Change 5 — Compact-aware Read-Cache (Reflex 1)

Trial implementation of audit finding #4.

## What it is

A fingerprint-based read-cache (mtime + size + sha256) that lets pre-edit-guard
trust a previous Read of a file as long as the file has not actually changed.
The current production `wasFileReadRecently` in `src/shared/config.mjs` uses
the last-compaction timestamp as a hard cutoff — every read before the
compaction is treated stale, even when the file is byte-for-byte identical.
That is the bug this trial fixes.

## What is here

```
_trial/change-5-compact-aware-readcache/
├── src/
│   ├── read-cache-record.mjs    # records Read events with fingerprint
│   ├── read-cache-validate.mjs  # returns {stillValid, reason, recordedAt}
│   └── post-compact-mark.mjs    # marks compaction WITHOUT clearing state
├── state/                       # trial-only sandbox state file lives here
├── _test/
│   └── run-tests.mjs            # 8 strict test cases
├── docs/
│   ├── integration-glue.md      # graduation patch (text-only, do NOT apply)
│   └── token-economy.md         # expected savings + honesty check
└── README.md
```

## How to run

```
AXHY_ORCHESTRATOR=off node _trial/change-5-compact-aware-readcache/_test/run-tests.mjs
```

Expected: `FINAL: 8/8 PASS`.

## Test matrix (8 strict)

1. **T1 record+validate.** Record then validate — `stillValid:true`.
2. **T2 mtime invalidates.** Bump mtime — `reason:"mtime changed"`.
3. **T3 size invalidates.** Append a byte with mtime pinned — `reason:"size changed"`.
4. **T4 sha catches stealth.** Rewrite same-length content, mtime pinned — `reason:"content hash mismatch"`.
5. **T5 compaction preserves state.** Mark compaction, all reads still valid.
6. **T6 concurrent recordings.** 10 parallel records survive (with fence).
7. **T7 missing file.** Removed file — `reason:"file missing"`, no crash.
8. **T8 corrupt state.** Garbage JSON — fail-closed, no crash.

## Safety stance

- All filesystem ops wrapped in try/catch — never crashes the harness.
- Validator fails-closed on any corruption — never grants an edit on stale
  state.
- Trial state path is sibling to production `/tmp/axhy-*-read-state.json` so
  no collision while the prototype runs alongside production hooks.
- No production hook file is modified by this trial.

## Why this matters

See `docs/token-economy.md`. Conservatively: ~48k tokens/session, ~1.4M/month
of waste eliminated. Plus elimination of the false-friction blocks that
disrupted today's session 5+ times.

## Graduation

Five-session validation criteria in `docs/integration-glue.md`. The
production patches are documented as text-only diff — DO NOT APPLY without
running validation first.
