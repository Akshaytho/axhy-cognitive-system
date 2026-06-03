<!-- [ORCHESTRATOR_EXCEPTION] new file, entry point for trial review; cohesive with handoff work -->
# Cognitive-system trial index — 2026-05-31

**Branch:** `axhy/self-improvements-trial-2026-05-31` (LOCAL-ONLY — never pushed)
**Created:** 2026-05-31 late evening IST
**Purpose:** First file the next session opens when reviewing the trial. Founder picks trial format / graduation criteria / which changes to discard or graduate BEFORE more changes get built.

---

## What this trial is

The persona-graph route-audit methodology (committed to brain at `bcc754e`) was applied to the cognitive system itself as a meta-audit. The audit surfaced 22 gaps. Five concrete changes were built against those gaps — none committed; all sit in worktree only. Each change carries its own README, src, unit-tests, and graduation criteria.

The shape of the trial is itself a proposal. Founder approves (or revises) the trial format before any further work proceeds.

---

## Meta-audit (the why)

[`meta-audit/EVID-COGNITIVE-SYSTEM-PERSONA-GRAPH.md`](./meta-audit/EVID-COGNITIVE-SYSTEM-PERSONA-GRAPH.md)
- 234 LOC, 41 file:line citations
- 22 gaps ranked: 0 blockers, 6 HIGH, 11 MEDIUM, 5 LOW
- Justifies which gaps each of the 5 trial changes addresses

---

## The 5 trial changes

| # | Directory                                                                                | One-line description                                                              | Unit tests | Session validation               |
| - | ---------------------------------------------------------------------------------------- | --------------------------------------------------------------------------------- | ---------- | -------------------------------- |
| 1 | [`change-1-session-retro-hook/`](./change-1-session-retro-hook/README.md)                | SessionEnd hook stub writer — purges working-memory at session end                | 8/8        | 1/5 (manual fire tonight worked) |
| 2 | [`change-2-working-memory/`](./change-2-working-memory/README.md)                        | persistent cwd-scoped `working-memory.md` — survives compaction                   | 8/8        | 1/5 (in active use this session) |
| 3 | [`change-3-memory-firewall-block/`](./change-3-memory-firewall-block/README.md)          | memory-firewall PreToolUse hook: WARN → BLOCK on classifier hits                  | 7/8        | 0/5                              |
| 4 | [`change-4-self-protection-git-hooks/`](./change-4-self-protection-git-hooks/README.md)  | install guard hooks into cog-sys's own `.git/hooks` (idempotent)                  | 8/8        | 0/5                              |
| 5 | [`change-5-compact-aware-readcache/`](./change-5-compact-aware-readcache/README.md)      | Reflex 1 with mtime+size+sha256 fingerprint — **saves ~48k tokens / 1.4M / mo**   | 8/8        | 0/5                              |

Aggregate: **39/40 unit tests pass.** Change-3 T6 fails because `classifier.mjs:222` is missing the `EXTERNAL_INDICATORS` export — graduation requires a coupled production change (surface to founder, do not edit unilaterally). Change-6 (MY_PRINCIPLES update + brain dedupe) deferred pending founder approval of trial format.

---

## 5-session validation plan per change

Each change must observe behavior across 5 real sessions before graduating to `main`. See each change's `docs/graduation.md` or `README.md` for specifics. General template:

1. **Session 1 (built):** unit tests pass + 1 live trigger observed.
2. **Sessions 2-4:** behavior fires naturally during regular work; record outcome in `change-N-*/docs/observations.md`.
3. **Session 5:** if 0 regressions + 4+ positive triggers → graduate (move out of `_trial/`, write learning, ship in a dedicated PR). If regressions → debug or discard.

---

## Recommended review order

1. This file (you are here).
2. [`meta-audit/EVID-COGNITIVE-SYSTEM-PERSONA-GRAPH.md`](./meta-audit/EVID-COGNITIVE-SYSTEM-PERSONA-GRAPH.md) — what gaps justify the changes.
3. Each `change-N-*/README.md` — what the change does, why, and how to graduate it.
4. **Founder decision needed before more changes build:**
   - Is the trial format right (separate dirs, README + src + _test + docs)?
   - Are the 5-session graduation criteria right?
   - Any change to discard outright?
   - Any change to graduate now (skip the 5-session wait)?
   - Should change-6 (MY_PRINCIPLES update + brain dedupe) be built next, or wait?

---

## Hard rules for this trial branch

- **NEVER push** `axhy/self-improvements-trial-2026-05-31` to origin without explicit founder approval.
- **NEVER merge** trial changes to `main` without 5-session validation + founder approval.
- **NEVER edit** the cognitive system's own production hooks (`src/layer-1-hook/*`, `src/layer-2-mcp/*`) from inside the trial — coupled-change territory, requires separate PR/session.
- If T6 (change-3) needs `EXTERNAL_INDICATORS` export added to `src/layer-2-mcp/memory-firewall/classifier.mjs:222`, that is a coupled production change — surface to founder, do not edit unilaterally.

---

## Pointer back to axhy-v3 handoff

The product-side handoff lives at `/Users/thotaakshay/eclean_workspace/axhy-v3/handoff/NEXT_SESSION.md`. Its "Late 2026-05-31 addendum" section is the canonical pointer back to this file.

The live working-memory for mid-session state is at `/Users/thotaakshay/eclean_workspace/.claude/session-scratch/working-memory.md` — read at boot if it exists.
