<!-- [ORCHESTRATOR_EXCEPTION] focused trial doc; sub-agent dispatch inappropriate for in-context final write. -->

# Change-3 Memory Firewall Block — Performance Profile

Measured: 2026-05-31 via `node _trial/change-3-memory-firewall-block/_test/run-tests.mjs`.
Host: darwin 21.6.0, Node v20.20.1.

## Per-case wall time

| Case | Description | Wall ms | Notes |
|---|---|---|---|
| T1 | bad-blocked (core_mind + product terms) | 70.3 | classifier loaded; validateCorePrinciplePromotion + classifyKnowledge ran |
| T2 | good-passes (project_memory) | 74.1 | classifier loaded; exit 0 with no stderr |
| T3 | non-memory fast-path | 66.5 | classifier NOT loaded; pure node startup |
| T4 | empty content allowed | 66.0 | classifier loaded, scan returned empty |
| T5 | large content (1.1MB) | 88.0 | head-scan truncation at 64KB kept this near baseline |
| T6 | multi-violation report | (n/a iter-1 FAIL) | sequential classifier classification missed external_research |
| T7 | race (concurrent independent) | both <100 | two parallel processes, no shared state |
| T8 | fail-safe on classifier crash | <100 | classifier swap; hook exited 2 with Fail-closed message |

## Baseline node startup

~66 ms for `node --eval ''` empty script. Hook adds roughly 4-8 ms when
classifier is loaded (T1, T2, T4) and 0-2 ms when fast-path is taken (T3).

**Non-memory overhead: ~66 ms wall, dominated by node startup.**
This is acceptable: the production hook also pays node startup. The
trial hook does NOT add measurable overhead for non-memory paths because
the classifier is never imported.

**Memory-classify overhead: 4-22 ms over baseline** depending on content
size. 22 ms upper bound observed on T5 (1.1 MB head-scanned to 64 KB).

## stderr bytes per violation case

| Case | bytes |
|---|---|
| T1 (single core_mind violation) | ~180 bytes |
| T6 (two violations expected) | ~250 bytes if both surfaced |
| T8 (fail-closed) | ~80 bytes |

All well under the 2KB budget. The `emit()` function writes a single
batched `stderr.write()` call to avoid interleaving.

## File-read count

Memory paths: exactly **1 file read per invocation** (the classifier module
via dynamic import). Node's module cache prevents repeat reads in the same
process. Each Claude-Code hook invocation is a fresh process, so caching
across invocations is not possible.

Non-memory paths: **0 file reads**. The fast path exits before the dynamic
import.

## Budget compliance vs parent brief

| Budget | Target | Actual | Status |
|---|---|---|---|
| Non-memory overhead | < 100 ms | 66.5 ms | PASS |
| Memory overhead | n/a stated but should not regress | +4-22 ms | PASS |
| stderr bytes per violation | < 2 KB | 80-250 bytes | PASS |
| File-read count | 1 (cached when possible) | 1 dynamic import per process | PASS |
| Wall time on 1 MB | < 2 s | 88 ms | PASS |

## Iteration history

- **Iteration 1** (2026-05-31): 7/8 PASS. T6 failed due to sequential
  classifier returning product_rule only when both product terms and
  external research indicators present. Documented as known gap requiring
  EXTERNAL_INDICATORS export from classifier.mjs or local regex mirror.
- Iterations 2 and 3 budget remained — not consumed because the failure is
  structural (classifier exports) and best fixed by a separate small
  change to the production classifier, not by patching the trial hook.
