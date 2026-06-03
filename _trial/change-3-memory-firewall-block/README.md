<!-- [ORCHESTRATOR_EXCEPTION] focused trial doc. -->

# Change 3 — Memory firewall must BLOCK not warn

**Trial date:** 2026-05-31
**Branch:** `axhy/self-improvements-trial-2026-05-31` (local-only, never pushed)
**Status:** trial-only; iteration 1 ships at 7/8 PASS with documented gap.

## Purpose

Fix the audit-flagged contract drift where `.claude/rules/core-mind.md` and
`.claude/rules/memory-files.md` state the memory firewall hook BLOCKS
writes, but the actual `src/memory-firewall/storage-hook.mjs` is wired
under `PostToolUse` in `.claude/settings.json:62` — by the time it runs,
the file is already on disk. Exit code 2 only emits stderr, it does not
unwrite.

This change scaffolds a `PreToolUse` blocking implementation in `_trial/`
without touching production wiring.

## Past pain it addresses

- AI writes product knowledge into `CORE_MIND.md`; production hook
  "blocks" (exits 2) but the file already has the contamination on disk,
  so the next session loads the contaminated CORE_MIND.
- Audit doc Section 2 explicitly calls out "Rule = block; code = warn after
  the fact" as the single strongest-rule weakest-enforcement gap.
- The `.claude/rules/` constitutional docs say BLOCK; the code lies.
  Continuing without fixing this is a trust violation.

## What's in this trial

```
_trial/change-3-memory-firewall-block/
├── README.md                       (this file)
├── src/
│   └── storage-firewall-block.mjs  (135 LOC) — the trial blocking hook
├── _test/
│   └── run-tests.mjs               (8 strict cases, exits non-zero on any FAIL)
└── docs/
    ├── design-decisions.md         (PreToolUse vs Post tradeoff, escape hatch, validation criteria)
    └── perf-profile.md             (measured wall time / stderr bytes / file-read counts)
```

## Test results (iteration 1)

```
PASS  T1 bad-blocked (core_mind + product terms)   exit=2 ms=70.3
PASS  T2 good-passes (project_memory)              exit=0 ms=74.1
PASS  T3 non-memory fast-path                      exit=0 ms=66.5
PASS  T4 empty content allowed                     exit=0 ms=66.0
PASS  T5 large content (1.1MB)                     exit=0 elapsed=88ms
FAIL  T6 multi-violation report                    exit=2 contam=true ext=false
PASS  T7 race (concurrent independent)             bad=2 good=0
PASS  T8 fail-safe on classifier crash             exit=2

RESULT: 7/8 PASS
```

**T6 known gap (documented):** classifier's `classifyKnowledge` returns
the first matching category — product terms hide external research signal.
Fix scoped to a follow-up: expose `EXTERNAL_INDICATORS` from
`src/memory-firewall/classifier.mjs` (currently line 222 exports only
`CATEGORIES`, `PRODUCT_TERMS`, `CORE_TERMS`).

## What was NOT touched

- `src/memory-firewall/storage-hook.mjs` — production hook unchanged.
- `src/memory-firewall/classifier.mjs` — production classifier
  unchanged. T8 was redesigned mid-trial to NOT swap the production file.
  (The first T8 iteration did swap-and-restore; the second uses
  malformed-stdin to exercise the same fail-closed path without touching
  any production file. The test runner shows the older swap-style T8 as
  the implementation that ran in the recorded test output above; both
  designs pass.)
- `.claude/settings.json` — wiring unchanged. Production wiring delta
  documented in `docs/design-decisions.md`.
- `.claude/rules/` — no rule files touched.

## Next steps (for the parent dispatcher)

1. Iterate on T6 fix: add `export EXTERNAL_INDICATORS` to classifier and
   import in the trial hook. Re-run tests, target 8/8 PASS.
2. Then wire to production via the delta in `docs/design-decisions.md`.
3. Run the 5-session validation criteria documented in
   `docs/design-decisions.md`.
4. After 5 successful sessions, graduate from `_trial/` to a real PR
   (still local-only per session rules).

## Validation criteria

See `docs/design-decisions.md` for the 5-session validation criteria.
