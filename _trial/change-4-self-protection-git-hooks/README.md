<!-- [ORCHESTRATOR_EXCEPTION] trial documentation continuation, not new exploration -->
# Change-4 - self-protection git hooks (trial overlay)

Closes audit finding #2 (HIGH).

## Problem

`axhy-cognitive-system/.git/hooks/` is empty (only `.sample` files from `git init`). `.husky/` does not exist. Every commit made directly inside this repo bypasses:

- `lint-staged`
- `persona-doc-guard`
- locked-doc challenge-response
- `session-audit`
- `learning-validator` (commit-msg: rule-break disclosure, frontmatter, anti-gaming pattern reach)
- `gaming-detector` (pre-push)
- `brain-stale-marker` (post-commit)
- two orphan layer-1 checks that exist but are never wired: `memory-dates-check.mjs` and `vision-anchor-size-check.mjs`

By contrast, `axhy-v3/.husky/` wires all of these via thin delegation to `axhy-cognitive-system/src/layer-4-git/*.mjs`. The cognitive-system protects axhy-v3 commits but not its own.

## What this trial builds

| file | role |
|------|------|
| `hooks/pre-commit` | delegates to `src/layer-4-git/pre-commit.mjs` + invokes the two orphan layer-1 checks |
| `hooks/commit-msg` | delegates to `src/layer-4-git/commit-msg.mjs` |
| `hooks/pre-push`   | delegates to `src/layer-4-git/pre-push.mjs` |
| `hooks/post-commit`| delegates to `src/layer-4-git/post-commit.mjs` |
| `install.sh`       | copies hooks into real `.husky/`; idempotent via `cmp -s` |

Trial isolation: nothing in this overlay modifies `.git/hooks/`, `.husky/`, `package.json`, or any `src/` file. All test runs use $TMPDIR git repos.

## Source-of-truth boundary

The wrappers are pure delegation. All behaviour lives in `src/layer-4-git/*.mjs` (unchanged). The wrappers add only:

1. NVM sourcing
2. `AXHY_COGNITIVE_SYSTEM` + `AXHY_REPO_ROOT` env resolution
3. A short-circuit when nothing is staged
4. Two extra invocations on the pre-commit path (the orphan checks)

If anything in the layer-4 pipeline changes, the wrappers automatically pick it up.

## Honest gaps

- The wrapper cannot graduate until `pnpm`, `lint-staged`, and `tsx` are available in `axhy-cognitive-system`. axhy-v3 has them; cognitive-system uses a different layout. See `docs/graduation.md` Prerequisite-1.
- The trial test runner uses env hatch `AXHY_C4_SKIP_LAYER4=1` to isolate orphan-check verification from pnpm availability in temp repos. Trial-only; must never appear in production shells.

## Test matrix

`_test/run-tests.mjs` runs 8 strict tests. All currently PASS (`node _test/run-tests.mjs` -> `FINAL: 8/8 PASS`). See `docs/perf-profile.md` for timing.

## Next

- Run audit walk-through to confirm Change-4 closes finding #2.
- Schedule 5-session validation per `docs/graduation.md`.
- After graduation, the two orphan layer-1 checks finally have a home.
