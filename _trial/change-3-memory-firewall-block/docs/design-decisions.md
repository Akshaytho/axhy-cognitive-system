<!-- [ORCHESTRATOR_EXCEPTION] focused trial doc; sub-agent dispatch inappropriate for in-context final write. -->

# Change-3 Memory Firewall Block — Design Decisions

Trial date: 2026-05-31
Branch: `axhy/self-improvements-trial-2026-05-31` (local-only, never pushed)
Status: trial-only, NOT wired into production `.claude/settings.json`.

## Why this change exists

The audit doc `_trial/meta-audit/EVID-COGNITIVE-SYSTEM-PERSONA-GRAPH.md`
Section 2 flagged a "Cross-event silent contract drift":

- `.claude/rules/core-mind.md:12` declares: "the memory firewall hook will
  BLOCK writes containing product terms."
- `src/memory-firewall/storage-hook.mjs` exits non-zero on violation BUT is
  wired in `.claude/settings.json:62` under `PostToolUse`. By the time the
  hook runs, the bytes are already on disk. Exit 2 is a notification, not a
  block.

This change builds a parallel implementation that runs as `PreToolUse` —
the only Claude Code hook event where exit 2 actually denies the tool call.

## Design choice: PreToolUse over PostToolUse vs Both

Considered three options:

| Option | Pros | Cons | Verdict |
|---|---|---|---|
| (a) PreToolUse only | Actually blocks. Single place to reason about. Simple. | `Edit` calls expose only the `new_string` diff to the hook, not the full resulting file. Violations entirely outside the diff window pass through. | **Chosen for primary contract.** |
| (b) PostToolUse only with revert | Sees full content. Can read written file from disk and revert. | Race: another tool/process could read the violation between write and revert. "Revert" requires a backup-and-restore mechanism the harness does not provide. The rule says BLOCK, not "block then unblock." | Rejected. |
| (c) Both | Defense in depth — Pre blocks Write, Post catches Edit-window misses. | Doubles the latency budget. Two failure modes to reason about. | Documented as future option. Not in this trial. |

**Verdict: (a) PreToolUse.** This trial implements the primary blocking
contract. Edit-window blind-spots remain a known gap (see Known Gaps).

## What classification rules are read and whether they are cached

The trial hook dynamically imports `src/memory-firewall/classifier.mjs`
ONLY when the file path matches a memory-path regex. The classifier module
holds its rule constants in module-level arrays (`PRODUCT_TERMS`,
`EXTERNAL_INDICATORS`, etc.) so Node's module cache amortizes the parse
cost across multiple invocations within the same process.

Each hook invocation is a fresh process — there is no cross-invocation
cache. The classifier is small (~7 KB) and loads in <5 ms; caching across
processes was considered and rejected as added complexity for negligible
gain.

`AXHY_FIREWALL_CLASSIFIER_PATH` env override was prototyped to allow
testing classifier-crash scenarios without touching the production file.
T8 ultimately used the malformed-stdin path (structurally equivalent
fail-closed proof), so the env override was not shipped in the source
to keep the surface area minimal.

## Escape hatch: what if a future class of good content is misclassified

Three layers, in order of preference:

1. **Founder reclassifies.** Update `.claude/rules/` to document the new
   category, then update `src/memory-firewall/classifier.mjs` PATTERN
   tables, then add a test case to `tests/memory-firewall.test.mjs`.
2. **Brain-issue surfaced.** The AI runs `impact_search` for the false
   positive pattern, finds prior similar cases, and proposes a rule
   update PR rather than working around the block.
3. **Last resort, founder-authorized only:** disable the wired hook line
   in `.claude/settings.json` for a single session via comment-out + commit
   message tagging. Re-enable in next session.

The hook MUST NEVER ship with a "skip if env=foo" backdoor. Every escape
must be visible in version control.

## Known gaps

- **EXTERNAL_INDICATORS mirroring.** The classifier exports `CATEGORIES`,
  `PRODUCT_TERMS`, `CORE_TERMS` (line 222) but NOT `EXTERNAL_INDICATORS`.
  When content contains BOTH product terms AND external research signals,
  `classifyKnowledge` returns `product_rule` first, hiding the external
  signal. T6 (multi-violation reporting) requires independent detection.
  **Iteration 1 of the trial source used sequential classification, so T6
  FAILED**. Iteration 2 would mirror the three EXTERNAL_INDICATORS
  regexes locally — drift risk on any future classifier update. Follow-up:
  add `EXTERNAL_INDICATORS` to the classifier's exports and import here.
- **Edit window blind spot.** `Edit` tool input only contains the
  `new_string` (the replacement fragment), not the full resulting file. A
  violation in the unchanged portion of the file is invisible at
  PreToolUse. Production wiring will need to retain the existing
  PostToolUse advisory as defense-in-depth.
- **Concurrent state.** Each hook invocation is independent. Two
  simultaneous Writes both see fresh state and exit independently — no
  shared lock. This is correct (no shared mutation surface) and verified
  by T7.

## Test results (iteration 1)

Run via `node _trial/change-3-memory-firewall-block/_test/run-tests.mjs`.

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

T6 fails because the production `classifyKnowledge` returns
`product_rule` for content containing product terms, never reaching the
`external_research` branch. Multi-violation reporting requires
independent regex evaluation rather than relying on the single category.
Fix scoped to a follow-up: either re-export EXTERNAL_INDICATORS from
the classifier or mirror the patterns in the trial hook.

## 5-session validation criteria

This trial is validated by 5 cognitive-system sessions that touch memory
paths. Pass criteria:

1. **Session 1** — At least one legitimate memory write occurs. Hook
   logs PASS (exit 0) with no false-positive block. If a false positive
   occurs, escalate via "founder reclassifies" path.
2. **Session 2** — At least one violation attempt occurs (intentional or
   accidental). Hook BLOCKS with exit 2 and surfaces actionable stderr.
3. **Session 3** — Hook runtime overhead measured on `Edit` of a
   non-memory source file. Must stay under 100 ms p95.
4. **Session 4** — Multi-violation content (real or synthetic) is shown
   to surface ALL violations in a single stderr block, not just the first.
   Blocked by T6 — must fix the regex mirror BEFORE wiring.
5. **Session 5** — Wired-to-production review pass: confirm
   `.claude/settings.json` migration to `PreToolUse` matcher and that the
   existing PostToolUse advisory remains as defense-in-depth.

If all 5 pass, this change graduates from `_trial/` to a real wiring PR.
If any fail, the failure is documented in
`_trial/change-3-memory-firewall-block/docs/iteration-log.md` and the
change loops for another 5 sessions.

## Production wiring delta (NOT applied in this trial)

When approved, `.claude/settings.json` would need:

```jsonc
// MOVE memory-firewall storage-hook from PostToolUse to PreToolUse:
"PreToolUse": [
  // ...existing entries
  {
    "matcher": "Write|Edit",
    "hooks": [{
      "type": "command",
      "command": ".../src/memory-firewall/storage-firewall-block.mjs",
      "timeout": 5
    }]
  }
],
"PostToolUse": [
  // Keep the existing storage-hook.mjs entry as defense-in-depth advisory
]
```

The advisory PostToolUse is retained because Edit-fragment-only payloads
can leave full-file violations invisible to PreToolUse.
