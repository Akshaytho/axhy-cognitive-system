<!-- [ORCHESTRATOR_EXCEPTION] trial documentation continuation, not new exploration -->
# Change-4 graduation path

Closes audit finding #2 (HIGH): cognitive-system's own commits bypass every guard because `.git/hooks/` is empty and `.husky/` does not exist.

## Prerequisites (must pass BEFORE graduation)

### Prerequisite-1 - pnpm + lint-staged + tsx available in axhy-cognitive-system

The layer-4 pre-commit.mjs script (unchanged source-of-truth) invokes:
- `pnpm exec lint-staged` at line 23
- `packages/ai-tools/node_modules/.bin/tsx packages/ai-tools/src/session-audit.ts` at lines 82-92

These paths exist in `axhy-v3` because that monorepo defines lint-staged + ai-tools workspace. `axhy-cognitive-system` is a separate repo. Before graduating Change-4, confirm:

```
cd /Users/thotaakshay/eclean_workspace/axhy-cognitive-system
test -f packages/ai-tools/node_modules/.bin/tsx && echo "tsx OK" || echo "tsx MISSING"
test -f packages/ai-tools/src/session-audit.ts && echo "audit OK" || echo "audit MISSING"
grep -q lint-staged package.json && echo "lint-staged OK" || echo "lint-staged MISSING"
```

If any line returns MISSING, add the dependency to `package.json` (and run `pnpm install`) BEFORE running `install.sh`. Otherwise every commit will fail at the lint-staged step.

### Prerequisite-2 - husky package installed

```
grep -q '"husky"' package.json && echo "husky OK" || echo "husky MISSING"
```

If MISSING: add `"husky": "^9.1.0"` to devDependencies and `"prepare": "husky"` to scripts. Run `pnpm install`.

### Prerequisite-3 - Change-3 (memory firewall) trial status

Change-3 lives at `_trial/change-3-memory-firewall-block/`. It is independent of Change-4 (one guards storage hook, the other guards git hooks) but they overlap in scope: both close audit findings about absent self-protection.

Install order: Change-3 first, Change-4 second. Reason: Change-3 protects against bad writes to memory; Change-4 protects against bad commits of those writes. Belt-then-suspenders. If both are valid trial-graduated, install them in the same maintenance window but commit them as separate atomic steps.

## Graduation procedure

```
# 1. Confirm prerequisites
cd /Users/thotaakshay/eclean_workspace/axhy-cognitive-system
bash _trial/change-4-self-protection-git-hooks/install.sh --dry-run

# 2. Run real install
bash _trial/change-4-self-protection-git-hooks/install.sh

# 3. Verify
ls -la .husky/

# 4. Smoke test
echo "graduation smoke" > /tmp/smoke && cp /tmp/smoke memory/note.md
git add memory/note.md
git commit -m "test: change-4 graduation smoke"
```

## Rollback

```
rm -rf /Users/thotaakshay/eclean_workspace/axhy-cognitive-system/.husky
```

Re-init from axhy-v3 pattern:
```
mkdir -p .husky/_
bash _trial/change-4-self-protection-git-hooks/install.sh
```

## 5-session validation criteria

1. Session 1 (graduation day): install.sh runs cleanly. Smoke test commit passes. Audit clean.
2. Session 2: at least 3 real commits with staged files trigger the full chain.
3. Session 3: intentionally introduce a relative-time token to a memory file. Verify pre-commit warning. Fix it. Commit.
4. Session 4: stage a docs/learnings/*.md file without check_pattern frontmatter. Verify commit-msg blocks. Fix frontmatter. Commit.
5. Session 5: run `git push` against a non-empty diff. Verify pre-push audit + gaming-detector run.

Pass = all 5 sessions exhibit expected behaviour. Any unexpected failure halts graduation.

## Trial-only environment hatches NOT for production

`AXHY_C4_SKIP_LAYER4=1` - set ONLY by `_test/run-tests.mjs` to isolate orphan checks from pnpm/tsx availability. `install.sh` does not propagate this variable. In production the wrapper always invokes layer-4. If `AXHY_C4_SKIP_LAYER4` ever appears in a developer's shell environment, that is a bug and Change-4 has been compromised.

## Known limitations after graduation

- Hook overhead is ~600 ms per commit (mostly node startup x2 for orphan checks). Acceptable for single-developer workflow.
- post-commit's brain rebuild is fire-and-forget (lines 44-63 of post-commit.mjs). If `pnpm --filter @axhy/ai-tools brain:build` fails silently, the lock file remains until cleanup. Existing layer-4 behaviour, not introduced by the wrapper.
- Wrapper does NOT enforce that the cognitive-system repo's CI also runs these checks. Out of scope for Change-4.
