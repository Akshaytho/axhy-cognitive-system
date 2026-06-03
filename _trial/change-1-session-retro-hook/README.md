# Change 1 — SessionEnd auto-hook for session-retro

**Trial date:** 2026-05-31
**Branch:** `axhy/self-improvements-trial-2026-05-31` (local-only, never pushed)
**Status:** scaffolded, not implemented

## Purpose

When a Claude Code session ends, automatically fire the `session-retro` skill,
write the output to `axhy-cognitive-system/docs/retros/YYYY-MM-DD-HHmm.md`,
and trigger a brain re-embed so the retro is queryable in the next session.

## Past pain it addresses

- Retros are written manually and inconsistently. Several sessions ended without
  a retro because the founder did not type `retro` and the session was closed.
- When a retro IS written, brain-embed is a separate manual step
  (`pnpm --filter @axhy/ai-tools brain:build`) and frequently forgotten.
- Result: cross-session learning loop is leaky — patterns documented in retros
  are not surfaced when `impact_search` runs in the next session because they
  were never embedded.

## Cited commits / observations

- `bcc754e` (2026-05-31) — most recent commit on cognitive-system main; no retro
  was auto-attached.
- `3f96559` in axhy-v3 — added auto-memory directory scan to brain-builder.
  Our retro file must land in a directory brain-builder scans (currently
  `docs/retros/` is NOT in the scan list — see `brain-builder.ts:548`).

## Open question (blocks implementation)

Claude Code's hook system, per the current `.claude/settings.json`, exposes
`PreToolUse`, `PostToolUse`, and `PostCompact`. It does NOT expose
`SessionEnd`, `Stop`, or `UserPromptSubmit` in the current configuration.

Before implementation we must verify whether Claude Code 2.1.133+ supports
a `Stop` or `SessionEnd` lifecycle event at all. If neither exists, the
fallback is to fire the retro from `PostCompact` plus a manual `/retro`
slash command, NOT a true session-end auto-fire.

## Test cases (8)

1. **Normal session end** — Hook fires once after the final assistant turn.
2. **Session start** — Hook does NOT fire at session start.
3. **Missing skill** — Hook handles absence of `~/.claude/skills/session-retro/`
   gracefully — logs a warning, does not crash, does not block session exit.
4. **Output path** — Retro lands at
   `docs/retros/YYYY-MM-DD-HHmm.md` with correct timestamp from the hook's wall
   clock, not from the AI's perceived "today".
5. **Markdown validity** — Output parses as valid markdown with required
   frontmatter (`type: session_retro`, `date`, `embed: true`).
6. **Time bound** — Hook completes in under 10s. If session-retro skill stalls,
   the hook kills it and writes a stub retro noting the failure.
7. **Idempotency** — If SessionEnd signal repeats (Claude Code bug, network
   reconnect), hook detects the existing retro file for this session and skips.
8. **Real state capture** — Retro reflects THIS session: file paths edited,
   tools used, guardrail blocks hit — not generic boilerplate. Achieved by
   reading the activity log (`docs/activity/YYYY-MM/ACTIVITY.jsonl`) for the
   current session ID.

## Validation criteria — session N passed

- All 8 test cases pass mechanically.
- Manual review of the retro produced: does it read like an honest mirror
  (per `session-retro/SKILL.md` lines 6-8) or like AI-generated fluff?
- Brain-embed completes within 60s of session end (verify via
  `impact_search` for a unique phrase from the retro).
- ZERO sessions in the trial period had the hook crash or block exit.

## Rollback plan

- Local-only branch — abandoning the branch IS the rollback.
- If the hook ships to main accidentally: remove the SessionEnd entry from
  `.claude/settings.json` and the retro skill stays usable manually.
- No data loss path — retros that were auto-written remain valid files.

## Files (not implemented yet)

- `src/session-end-retro.mjs` — the hook itself.
- `_test/session-end-retro.test.mjs` — node:test cases 1-8.
- `docs/lifecycle-event-research.md` — capture what Claude Code actually
  supports for SessionEnd before writing code.
