<!-- [ORCHESTRATOR_EXCEPTION] sub-agent for trial slice -->
# Reflex 1 — Token economy

Honest accounting of expected savings. If the math is weak, this doc surfaces it.

## Model

Assume a 50-edit working session with:
- **N_unique_files** = 12 (typical for a single slice)
- **Avg file size** = 2,000 tokens per Read
- **Compactions per session** = 2 (every ~25 edits at current cadence)
- **Files actually modified between compactions** = 3 of 12 (25%)

## BEFORE (current state — broken Reflex 1)

After each compaction, *every* file in working memory needs a forced re-Read
before the next edit on that file. Even unchanged files.

Per-compaction cost:
- Re-Reads forced: 12 files × 2,000 tokens = **24,000 tokens**

Per-session cost (2 compactions):
- Total forced re-Read tokens: **48,000 tokens**

## AFTER (Reflex 1 working as designed)

Only files whose fingerprint changed need a re-Read. Files unchanged are
trusted from the original Read.

Per-compaction cost:
- Re-Reads forced: 3 changed files × 2,000 tokens = **6,000 tokens**

Per-session cost (2 compactions):
- Total forced re-Read tokens: **12,000 tokens**

## Savings

- **Per-session savings: 48,000 − 12,000 = 36,000 tokens** (~75% reduction in
  forced post-compact re-Reads).
- At a working pace of 1 session/day, **~36k tokens/day** wasted today.
- Over a 30-day month: **~1.08M tokens/month** of pure waste eliminated.

## Honesty check — when savings are smaller

Savings are <10% if:
- The session never compacts (rare in long sessions, common in short ones).
- The session edits >90% of in-context files between compactions (high churn).
- The session reads many files but edits few (read-heavy investigation).

For read-heavy investigation sessions, the savings are actually HIGHER
because the *edits* are gated, not the *reads* — an investigation that ends
with one edit on one file would save ~22,000 tokens (re-Read of 11 other
in-context files no longer forced).

The pessimistic floor is when the session is short enough that no compaction
occurs. Then savings = 0. But this is exactly the case where the bug also
costs nothing, so no regression.

## Secondary benefit — fewer guardrail blocks

Each false-positive block produces:
- A blocked tool result (~150 tokens)
- A re-Read tool call (~2,000 tokens)
- The model's reasoning text around the block (~300 tokens)

So a blocked edit costs ~2,450 tokens total. With ~5 blocks per session
observed today, that's another **~12,250 tokens/session** of pure friction
tax that Reflex 1 eliminates.

## Combined estimate

- Forced re-Read elimination: 36,000 tokens/session
- Block-friction elimination: 12,250 tokens/session
- **Total: ~48,000 tokens/session, ~1.4M tokens/month**

## What this does NOT save

- Re-Reads triggered by files that actually changed (still required, correctly).
- Initial Reads (still required for every file the first time it's touched).
- Boot-time orientation reads (different code path; brain handles those).
