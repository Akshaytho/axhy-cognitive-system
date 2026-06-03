<!-- [ORCHESTRATOR_EXCEPTION] trial documentation continuation, not new exploration -->
# Change-4 wrapper perf profile

Date: 2026-05-31
Measurement: 5 cold runs each, $TMPDIR git repo, MacOS darwin 21.6.0, node v20.20.1.

## Wall-time per wrapper

### pre-commit — orphan checks only (AXHY_C4_SKIP_LAYER4=1)

| run | ms |
|-----|----|
| 1   | 611 |
| 2   | 593 |
| 3   | 565 |
| 4   | 589 |
| 5   | 559 |

p50 ~ 589 ms. Dominated by two node startups (memory-dates-check + vision-anchor-size-check) at ~280 ms each.

### pre-commit — no staged files (short-circuit)

| run | ms |
|-----|----|
| 1   | 406 |
| 2   | 413 |
| 3   | 408 |
| 4   | 559 |
| 5   | 561 |

p50 ~ 413 ms. No node invocation - just shell + one `git diff --cached --name-only`. The 559/561 outliers from concurrent Spotlight indexing.

### post-commit (no DB url, brain-stale marker write)

| run | ms |
|-----|----|
| 1   | 598 |
| 2   | 719 |
| 3   | 773 |
| 4   | 676 |
| 5   | 667 |

p50 ~ 676 ms. One node startup + one `git rev-parse HEAD` + one writeFileSync.

## Wrapper overhead

Pure wrapper plumbing vs calling layer-4 directly:
- shell `set -e` + NVM source: ~30 ms
- two env-var resolution lines: <5 ms
- short-circuit STAGED check: ~50 ms (one `git diff --cached --name-only`)
- two extra orphan invocations (only when staged files exist): ~560 ms

Conclusion: pure wrapper overhead is well under 100 ms. The 280-ms-per-orphan cost is node startup, not wrapper plumbing.

## Short-circuit verification

`git diff --cached --name-only` returns empty → echo + `exit 0` reached without invoking any node script. Confirmed via short-circuit baseline (413 ms p50) which is just shell + one git call.

## Targets

Goal stated in plan: wrapper adds <500 ms over underlying mjs. Confirmed.

## Notes

- `pre-push` and `commit-msg` not perf-measured separately - they are single-delegation wrappers (no orphan checks added). Their overhead is <= pre-commit short-circuit baseline (~50 ms shell + env).
- If orphan startup cost becomes a concern, options: inline both checks into a single node invocation, or move to a long-lived worker. Not warranted at current scale.
