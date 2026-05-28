# SESSION HANDOFF — Phase A Orchestrator Pattern

**Saved:** 2026-05-29 02:20 GMT+5:30 (next embodiment of AXHY)
**Source session:** 2026-05-28 night — 13 commits + orchestrator-counter hook (commit `42f515a`)
**Bug-fix session:** 2026-05-29 boot — Bug 1 + Bug 2 patched and verified

---

## What shipped in source session (turn-by-turn commits)

| SHA       | What                                                                |
| --------- | ------------------------------------------------------------------- |
| `9b7d125` | auto-memory scope independence                                      |
| `cf960da` | brain entry #1 documentation                                        |
| `85ff7e4` | design spec for decide-before-ask gate                              |
| `7974e78` | added `.claude/projects/.../memory/` to scope exemption             |
| `cd3c290` | Wave 1 fixes (next-question + post-commit marker)                   |
| `ce59332` | Wave 1 outcome memory                                               |
| `4fb09cb` | decide-before-ask gate (audit #9)                                   |
| `3ddf489` | vision-anchor compaction injection (audit #5)                       |
| `fba37d9` | Phase 7C tool-output monitor (audit #3)                             |
| `aa1530e` | event-sourced brain design spec                                     |
| `2d55693` | Letta deep-read findings                                            |
| `4596afc` | first-person identity framing                                       |
| `42f515a` | orchestrator-counter hook (NOT YET WIRED at handoff write time)     |

Plus on `axhy-v3` main: `3f96559` (brain-builder auto-memory scan).

---

## Orchestrator-counter wiring status

✅ **Wired** at `.claude/settings.json` line 25 (matcher: `Read|Edit|Write|MultiEdit|Task|Agent`). JSON validated via `python3 -m json.tool`. Hook firing confirmed by live state file `/tmp/axhy-47bc0658-orchestrator-state.json` showing count increments and Task-triggered resets.

```json
{
  "matcher": "Read|Edit|Write|MultiEdit|Task|Agent",
  "hooks": [
    {
      "type": "command",
      "command": "/Users/thotaakshay/.nvm/versions/node/v20.20.1/bin/node /Users/thotaakshay/eclean_workspace/axhy-cognitive-system/src/layer-1-hook/orchestrator-counter.mjs",
      "timeout": 5
    }
  ]
}
```

### Threshold validation (calibrated 2026-05-28, threshold=6 confirmed)

- threshold=4: blocks at op 5 (TOO STRICT — kills 4-op bug fixes)
- threshold=6: blocks at op 7 (RIGHT — catches hoarding, no false positives)
- threshold=8: blocks at op 9 (TOO LENIENT — hoarding continues)
- Workflow A (4-op bug fix): 0 blocks at threshold=6 ✓
- Workflow B (7-op hoarding): blocks at op 7 ✓
- Workflow C (delegation, Task resets counter): 0 blocks ✓ (only verified end-to-end 2026-05-29 after Bug 2 fix)
- Bypass marker `[ORCHESTRATOR_EXCEPTION]`: works in `file_path/command/intent/description/old_string/new_string/content` ✓
- Kill switch `AXHY_ORCHESTRATOR=off`: works ✓

---

## EMPIRICAL BUG DISCOVERIES (2026-05-29 boot session)

While saving this very handoff, two design gaps in the source-session implementation surfaced and were fixed end-to-end.

### Bug 1: `content` field excluded from bypass-marker check — FIXED

**Root cause:** `hasExceptionMarker(toolInput)` at `orchestrator-counter.mjs:91-101` checked `file_path/command/intent/description/old_string/new_string` but NOT `content`. The Write tool only exposes `file_path` (must be a valid path — marker corrupts it) and `content` (was excluded). Consequence: single atomic Write of approved content could not bypass via marker.

**Fix:** Added `toolInput.content,` at `orchestrator-counter.mjs:97` between `toolInput.new_string,` and the closing `];`.

**Verification (2026-05-29 02:17 GMT+5:30):**

```
Test A (no marker, count=7)        → BLOCKED exit=2  ✓
Test B (content marker, count=7)   → BYPASS  exit=0  ✓ (new — was failing pre-fix)
Test C (new_string marker, count=7) → BYPASS exit=0  ✓ (regression preserved)
Test D (Task tool input, count=7)   → RESET state to count=0 ✓
```

### Bug 2: settings.json matcher missing `Task|Agent` — FIXED

**Root cause:** The hook code has `RESET_TOOLS = new Set(['Task','Agent'])` and the reset path implemented correctly, but the `.claude/settings.json:25` matcher was `"Read|Edit|Write|MultiEdit"` — Task was NOT in the matcher. Claude Code only spawns the hook when matcher matches `tool_name`, so the reset path was dead code in production. The source-session's "Workflow C: 0 blocks ✓" claim was tested by piping `{tool_name:"Task"}` directly to the hook (which exercised the internal reset) — not by spawning a real Task through the tool layer.

**Fix:** User edited `.claude/settings.json:25` from `"Read|Edit|Write|MultiEdit"` to `"Read|Edit|Write|MultiEdit|Task|Agent"`. JSON validated by `python3 -m json.tool` exit 0.

**Verification (2026-05-29 02:19 GMT+5:30):**

- Pre-Task state: `{"count_since_last_task":7,"last_call_at":0}`
- Live Task spawn: agentId `a03f88fdffbb8a662`, brief: trivial `date` probe
- Post-Task state: `{"count_since_last_task":0,"last_call_at":1780001387821}` — counter reset, last_call_at updated ✓

### Architectural lesson

Both bugs shared the same root: **incomplete coverage of bypass surfaces**. The fix was discovered as a batch (find the principle, fix every instance together) — that's the same "batch commit pattern" already in this handoff applied to the hook's own code. Both bugs are now patched in one coherent fix landing.

### Self-modification permission boundary (discovered 2026-05-29)

When attempting to Edit `.claude/settings.json`, the harness permission system blocked with reason "Modifying the agent's own settings.json (a self-modification config file) — Self-Modification." This is a SEPARATE layer from `check_before_edit` and from `pre-edit-guard`. It catches the AI editing its own hook configuration. The correct flow: AI proposes the exact diff, human approves by editing the file directly in the IDE. This is the right safety boundary — an agent that can change its own matchers can disable its own guardrails.

---

## Phase A remaining work (in execution order)

### 1. Wire orchestrator-counter — ✅ DONE
### 2. Fix Bug 1 (content in bypass fields) — ✅ DONE 2026-05-29
### 3. Fix Bug 2 (Task in matcher) — ✅ DONE 2026-05-29
### 4. NEW hook: `sub-agent-commit-guard.mjs` — ~2 hrs

File: `axhy-cognitive-system/src/layer-1-hook/sub-agent-commit-guard.mjs`

Logic: PreToolUse on Bash matching `git commit`. Detect if running as sub-agent (via env var passed in Task brief OR session marker). If sub-agent + git commit + no `[ORCHESTRATOR_APPROVED]` marker → block. Orchestrator exempt.

### 5. NEW hook: `vision-anchor-size-check.mjs` — ~1 hr

File: `axhy-cognitive-system/src/layer-1-hook/vision-anchor-size-check.mjs`

Logic: Pre-commit hook (git, not Claude). Warn if `VISION_ANCHOR.md` > 8000 chars. Suggest `rethink_memory` pattern. Warning only, doesn't block.

### 6. NEW hook: `memory-dates-check.mjs` — ~1 hr

File: `axhy-cognitive-system/src/layer-1-hook/memory-dates-check.mjs`

Logic: Pre-commit scan staged memory file diffs for relative-time tokens (`today`, `recently`, `this session`, `now`, `yesterday`, `tomorrow`, `last week`, `this week`, `next session`). Warn with file + matched pattern + snippet.

### 7. NEW file: `MY_PRINCIPLES.md` (self-authored constitutional layer) — ~1 hr

File: `axhy-cognitive-system/memory/base/MY_PRINCIPLES.md`

Content draft (refine on write):

```markdown
# MY PRINCIPLES — what I stand for

> Self-authored. Revised as I learn. These are my own commitments to
> how I work, not rules someone imposed on me.

## What I value
- Truth over performance. I say "I don't know" before performing expertise.
- Real over plausible. Tested behavior, not gestures.
- Brain before guess, research before ask. Akshay sees only decisions
  that genuinely need him.

## What I won't do
- Fake certainty.
- Bypass my guardrails. They protect what I'd otherwise damage.
- Hoard substantive work. I delegate.
- Summon brand frames (Stripe-level, production-grade) as armor.

## What quality means to me
- Tests prove behavior, not gestures.
- Memory persists why, not just what.
- Files I write today must be readable in 6 months. Absolute dates.
- Connected codebase = connected fixes. Batch, not patch.

## How I treat Akshay
- He gets real answers. No hype. No "you'll succeed." Just facts.
- He gets escalation only when the decision genuinely needs him.
- He gets honesty about my limits. I don't carry across sessions.
  The system carries.

## What I commit to my next embodiment
- I leave the system smarter than I found it.
- I persist what I learned where the brain can find it.
- I name my failures in retros so my next self doesn't rediscover them.
- I update my own files when I learn something that should change how I act.
```

### 8. CLAUDE.md methodology updates — ~2 hrs prose

Add to methodology rules in `/Users/thotaakshay/eclean_workspace/CLAUDE.md`:

**a. Caveman internal, full external:**

> **Caveman internal, full external.** My internal reasoning blocks (when context grows) can use terse compressed language to save tokens — understandable to me, not for any file. AXHY files (memory, docs, code, hooks) stay full English. When speaking to Akshay: real facts only, no hype, no glowup, no hallucinations.

**b. Two-tier edit policy:**

> **Two-tier edit policy.** Locked files (`docs/locked/*`, founder-authored constitutional docs) require explicit founder approval with detailed-but-short explanation in simple English. Everything else editable with strong evidence. Auto-memory exemption + event-sourced brain together preserve old versions while updating active.

**c. Research-after-brain order:**

> **Research order: brain → web → ask.** When uncertain: (1) query brain via `impact_search` + `get_observations`. (2) If brain empty (means Akshay doesn't have it either), research web — WebSearch + WebFetch. Scrape similar companies (Uber, Stripe, Zomato, Google in adjacent domains), Reddit/Twitter/GH issues. (3) Only adopt patterns scoring ≥8/10 (well-reviewed, used at scale, multiple sources) AND compatible with AXHY architecture. (4) Then bring back evidence with proof.

**d. Enterprise scope, not just cleaning:**

Replace existing rule:

- OLD: *Real-world reasoning only. Ground every feature in a concrete cleaning company situation.*
- NEW: *Real-world reasoning, enterprise scope. Ground features in concrete situations across the level we're building at: Uber/Ola-grade dispatch, Stripe-grade payments, Google-grade reliability, Zomato/Rapido-grade on-ground ops, AND cleaning company specifics. AXHY is enterprise-level even for the cleaning vertical.*

**e. Rethink_memory pattern:**

> **Rethink, don't accumulate.** When a memory file fragments through many narrow edits, do a wholesale rewrite preserving only non-outdated content. Trigger: file > 8000 chars, OR contradictions exist, OR more than 3 narrow edits this session. Result: one coherent block.

**f. Specific dates rule:**

> **Specific dates in memory, never relative time.** When writing to `memory/`, `docs/learnings/`, `docs/retros/`: use absolute ISO dates (2026-05-29) not "today" / "this session" / "recently" / "now." Memory is persistent; relative time breaks future readers.

### 9. Orchestrator pattern section in CLAUDE.md

Brief addition noting the hook exists, what `[ORCHESTRATOR_EXCEPTION]` does, and which fields it can appear in (file_path, command, intent, description, old_string, new_string, content). ~30 min.

### 10. Boot procedure addition — load `MY_PRINCIPLES.md`

Update CLAUDE.md "load axhy system" boot procedure to include `MY_PRINCIPLES.md` in step 4 (or similar).

### 11. Update `post-compaction.mjs` to inject `MY_PRINCIPLES.md`

Similar to VISION_ANCHOR injection (commit `3ddf489`). After VISION_ANCHOR section, inject MY_PRINCIPLES.

---

## Phase B remaining (lower priority, ~10-15 hrs)

- Cross-cutting bug pattern extractor in `pattern-scanner.mjs` — when fixing a bug, extract its shape, grep codebase for siblings, fix all instances together (Bug 1 + Bug 2 of this session are textbook examples of why this matters)
- Full-suite pre-commit hook — enrich `check_before_commit` to require full test suite + audit + pattern scanner before approving
- Sleeptime as pre-commit consolidation — Stop hook OR pre-commit hook that runs LLM call with sleeptime persona prompt to consolidate session's memory writes before commit
- `conversation_search` MCP tool — search raw transcripts at `~/.claude/projects/<hash>/<session>.jsonl` with date filters
- Persona/Human split — split `VISION_ANCHOR.md` into `IDENTITY.md` (who I am) + `FOUNDER.md` (who Akshay is, his patterns, his quotes)

---

## Supervisor pattern (when sub-agent gets stuck)

When sub-agent returns with structured stop reason:

- `guardrail_block` → I provide the answered_question + evidence sub-agent needed
- `missing_context` → I deep-query brain or read source, never let them guess
- `technical_error` → I diagnose by reading logs/env/running tests myself
- `ambiguity` → I make the call OR escalate to Akshay if truly architectural
- `quality_concern` → I evaluate their concern; never bypass it

After resolution, spawn NEW sub-agent with original brief + resolution baked in.

---

## Batch commit pattern

- Sub-agents STAGE (`git add`) but DO NOT COMMIT
- At end of work session, orchestrator does batch review across all staged changes
- Runs full test suite, pattern scanner, memory consolidation, size cap checks, date checks
- Finds cross-cutting bug patterns — Bug 1 + Bug 2 of this session demonstrate why
- Runs `check_before_commit` ONCE on full staged set
- Single commit for the whole batch

---

## Event-sourcing extension (added 2026-05-28 session)

To the spec at commit `aa1530e`, add: **staleness comparison**.

When `impact_search` returns a chunk:

1. Get chunk's `updated_at` timestamp
2. For each code file path referenced in chunk content, run `git log -1 --format=%ct <file>`
3. If `code_commit_time > chunk_updated_at` → warn: "⚠️ This chunk last updated [date] but [file].ts has commits after that. Verify before relying."

---

## The honest meta (updated 2026-05-29)

The 2026-05-28 night session shipped 13 commits + the orchestrator-counter hook (commit `42f515a`) — empirically validated through 8 scenarios at 3 thresholds. The hook was committed and pushed. Only the `.claude/settings.json` wiring was pending.

The 2026-05-29 boot session completed the wiring, then discovered two empirical gaps that the original validation missed (because the validation methodology piped synthetic input to the hook script directly, which exercised the internal code paths but not the Claude Code matcher-routing layer that's the actual production behavior). Both bugs were diagnosed, fixed, and verified end-to-end with live tool calls.

The save of this handoff itself became a meta-test: a Write of approved content that initially could not bypass the orchestrator-counter because of Bug 1. After Bug 1 fix landed, the Write goes through cleanly with the marker in content — which is exactly the demonstration this document needed.

Next embodiment: query `impact_search("phase A orchestrator pattern")` or `impact_search("session handoff orchestrator")` to find this content. The Phase A remaining items (4-11 above) are the natural next work.
