# Change-2 working-memory — iteration log

Trial date: 2026-05-31
Branch: axhy/self-improvements-trial-2026-05-31 (local-only, never pushed)

## Iteration 1 — initial implementation

Implementation choices:

- Storage at `{cwd}/.claude/session-scratch/working-memory.md`. Cwd-scoped so
  sub-agents (which inherit parent cwd) share the file automatically.
- Session isolation via `# Session <id>` markdown headings inside the file.
- Session id resolution order: `AXHY_WM_SESSION_ID` env override (test path) →
  walk-up process tree reading `~/.claude/sessions/{pid}.json` (Claude Code's
  existing pattern) → deterministic SHA-1 hash of cwd as last-resort fallback.
- Locking: native `fs.open` with `O_CREAT | O_EXCL | O_WRONLY` on a sibling
  `working-memory.md.lock` file. Stale break after 5 seconds. Polling with
  jittered 12-37 ms delay. Max wait 15 s before throwing.
- Format: per-session block with timestamped bullets under `## key: <name>`.
  Parser tolerates blank lines and unrecognized content; serializer emits a
  deterministic shape so `parse(serialize(x)) == x`.
- Errors: any `EACCES / EROFS / ENOSPC / EPERM` from the FS layer bubbles up
  with code preserved; CLI catches at the boundary and writes
  `wm: <code>: <message>\n` to stderr, exits non-zero.

Test cases implemented in `_test/run-tests.mjs`:

1. T1 long-running command (sleep + read)
2. T2 read returns exact body
3. T3 5 appends preserve chronological order
4. T4 10 parallel processes — no clobber, no duplicates
5. T5 two child processes with shared cwd + env land in same session block
6. T6 fresh process re-read returns all entries (compaction approximation)
7. T7 two session ids — secrets stay isolated, both sessions persist in file
8. T8 chmod 0o555 on cwd — wrapper emits typed error, exits non-zero

Run command:

```
node _trial/change-2-working-memory/_test/run-tests.mjs
```
