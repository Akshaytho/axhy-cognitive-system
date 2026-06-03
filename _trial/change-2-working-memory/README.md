# Change 2 — Persistent working-memory file per session

**Trial date:** 2026-05-31
**Branch:** `axhy/self-improvements-trial-2026-05-31` (local-only, never pushed)
**Status:** scaffolded, not implemented

## Purpose

Give each Claude Code session a writable scratch file at
`~/.claude/sessions/{session-id}/working-memory.md` (note: this directory
form does NOT exist today — see "Existing state" below). Provide thin
wrapper functions (`writeWorkingMemory`, `readWorkingMemory`,
`appendWorkingMemory`) that the AI uses instead of holding state in the
context window.

## Past pain it addresses

- Long sessions push older context out of the model's attention window.
  Important mid-session decisions (chosen patterns, abandoned approaches,
  open questions) are lost and the AI re-litigates them.
- Sub-agents dispatched via Task tool get a fresh context — they cannot see
  what the parent decided unless the parent explicitly passes it in the
  prompt. A shared file fixes this without prompt bloat.
- Post-compaction the AI sometimes drifts from the pre-compaction plan.
  A persistent working-memory file survives compaction.

## Existing state (research notes)

- `~/.claude/sessions/` exists with files named `{pid}.json` (e.g.
  `61326.json`) — NOT UUID-named directories.
- Each file contains the UUID `sessionId` field plus `cwd`, `pid`,
  `startedAt`, `procStart`, `version`, `kind`, `entrypoint`.
- Example: `{"pid":69583,"sessionId":"07540b5a-...","cwd":"...","startedAt":...}`
- So the wrapper must: read `~/.claude/sessions/{ppid-or-pid}.json` to
  derive the UUID, then write under
  `~/.claude/sessions/{sessionId}/working-memory.md`.
- The directory `~/.claude/sessions/{sessionId}/` does NOT exist today —
  wrapper must `mkdir -p` on first write.
- `~/.claude/projects/-Users-thotaakshay-eclean-workspace/` contains
  per-session auto-memory JSONL files keyed by sessionId. This is a
  better existing pattern to mirror.

## Cited commits / observations

- `3f96559` (axhy-v3) — established the auto-memory directory pattern that
  brain-builder scans. Working-memory follows the same shape.
- `2ae0cb8` — MY_PRINCIPLES.md establishes the self-authored layer pattern.
  Working-memory is the in-session equivalent.

## Test cases (8)

1. **Long-running command** — Write to working-memory, run `sleep 65`, read
   back — content intact, no truncation, file not locked.
2. **Round-trip fidelity** — Read returns exact bytes written (including
   trailing newlines, unicode, embedded backticks).
3. **Append ordering** — Three `appendWorkingMemory(line)` calls in
   sequence produce a file with the three lines in order, no interleaving.
4. **Concurrent-write safety** — Two child processes both call
   `appendWorkingMemory` simultaneously. Use `flock` or `proper-lockfile`
   semantics. Verify no line is dropped and no line is partially written.
5. **Sub-agent inheritance** — Spawn a Task sub-agent. Sub-agent reads
   `process.env.CLAUDE_SESSION_ID` (or derives via PID lookup) and writes
   to the SAME `working-memory.md` the parent sees. Round-trip confirmed.
6. **Post-compaction read** — After PostCompact hook fires, the file is
   still readable and contains pre-compaction state intact.
7. **Session isolation** — Two simulated sessions with different UUIDs
   produce independent files. Session A cannot read Session B's
   working-memory.
8. **Failure modes** — Simulate disk full (write to a tmpfs mounted with
   quota=0) and read-only FS. Wrapper throws a typed error with the path
   that failed and a one-line remediation hint — does not crash the AI.

## Validation criteria — session N passed

- All 8 test cases pass.
- During N real sessions, the AI used `writeWorkingMemory` at least 3 times
  per session and read it back at least once after compaction or sub-agent
  dispatch.
- Zero sessions had a working-memory write fail silently.
- Brain-embed not required for working-memory (it is session-local).

## Rollback plan

- Local branch — abandon to roll back.
- If shipped accidentally and broken: delete
  `~/.claude/sessions/*/working-memory.md` and unset any env var the
  wrapper depends on. No persistent corruption — files are session-scoped.

## Open questions (block implementation)

1. Does Claude Code expose `CLAUDE_SESSION_ID` as an env var to hooks
   and sub-agents? If not, the PID-to-sessionId resolver above is the
   only path and it must be tested for race conditions (PID reused after
   session exit).
2. Should working-memory be brain-embedded at session end? Default answer
   in this design: NO. Working-memory is ephemeral by intent. Retros
   (Change 1) carry the durable signal.
3. Size cap — should the wrapper truncate at, say, 64KB to prevent
   runaway growth? Recommend: warn at 16KB, hard cap at 64KB.

## Files (not implemented yet)

- `src/working-memory.mjs` — wrapper functions.
- `src/session-id-resolver.mjs` — PID-to-UUID lookup.
- `_test/working-memory.test.mjs` — node:test cases 1-8.
- `docs/working-memory-design.md` — the design doc the AI consults
  before deciding whether to write to working-memory or not.
