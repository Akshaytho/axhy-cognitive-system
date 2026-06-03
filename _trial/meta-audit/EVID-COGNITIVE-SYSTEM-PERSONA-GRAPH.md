# EVID — Cognitive System Persona-Graph Audit

**Date:** 2026-05-31
**Branch:** `axhy/self-improvements-trial-2026-05-31` (trial only, no commit)
**Rule applied:** `memory/base/feedback_persona_graph_route_audit.md` (committed bcc754e)
**Target:** AXHY cognitive system itself — every hook / guard / brain interface / memory file / skill treated as a "persona."

> Map each component → trigger → reads → writes → consumers. Diff brain vs code vs settings. Surface gaps.

---

## Section 1 — Hook inventory

Map of every `src/layer-*/` and `src/{memory-firewall,audit,personas,doc-drift,anti-corruption}/` entry, against actual wire status in `/Users/thotaakshay/eclean_workspace/.claude/settings.json` (the only project-level settings.json with a hooks block).

| File | Trigger event | Tool matcher | Reads | Writes | Wired? | Tests? |
|---|---|---|---|---|---|---|
| `src/layer-1-hook/pre-edit-guard.mjs:1` | PreToolUse | `Write\|Edit` | `/tmp/axhy-{h}-guardrail-state.json`, `plan-guardrail-state.json`, `done-guardrail-state.json`, read-state (`shared/config.mjs:25`) | stderr block/allow, decrements `edits_remaining`, signs state | YES `.claude/settings.json:6` | layer-1-hook.test.mjs |
| `src/layer-1-hook/sub-agent-commit-guard.mjs:1` | PreToolUse | `Bash` | tool_input.command, env `AXHY_COMMIT_GUARD` | `/tmp/axhy-{h}-commit-guard-audit.jsonl` | YES `.claude/settings.json:14` | layer-1-hook.test.mjs |
| `src/layer-1-hook/bash-guard.mjs:1` | PreToolUse | `Bash` | tool_input.command + WORKSPACE_ROOTS | stderr, exit 2 | YES `.claude/settings.json:23` | layer-1-hook.test.mjs |
| `src/layer-1-hook/orchestrator-counter.mjs:1` | PreToolUse | `Read\|Edit\|Write\|MultiEdit\|Task\|Agent` | `/tmp/axhy-{h}-orchestrator-state.json`, `AXHY_ORCHESTRATOR_THRESHOLD` | state file, audit log | YES `.claude/settings.json:32` | layer-1-hook.test.mjs |
| `src/layer-1-hook/pre-ask-guard.mjs:1` | PreToolUse | `AskUserQuestion` | tool_input + env `AXHY_DECIDE_BEFORE_ASK` | `/tmp/axhy-{h}-ask-guard-audit.jsonl` | YES `.claude/settings.json:41` | pre-ask-guard.test.mjs |
| `src/layer-1-hook/read-tracker.mjs:1` | PostToolUse | `Read` | tool_input.file_path | `/tmp/axhy-{h}-read-state.json` | YES `.claude/settings.json:52` (async) | layer-1-hook.test.mjs |
| `src/memory-firewall/storage-hook.mjs:1` | PostToolUse | `Write\|Edit` | classifier.mjs, file content | stderr warnings (advisory only) | YES `.claude/settings.json:62` | memory-firewall.test.mjs |
| `src/layer-1-hook/phase7c-monitor.mjs:1` | PostToolUse | `Bash\|Read` | tool_input/output | structured warnings | YES `.claude/settings.json:72` | phase7c-monitor.test.mjs |
| `src/layer-3-compaction/post-compaction.mjs:1` | PostCompact | — | CLAUDE.md, MY_PRINCIPLES.md, VISION_ANCHOR.md, handoff/NEXT_SESSION.md | injected context string | YES `.claude/settings.json:84` | layer-3-compaction.test.mjs |
| `src/layer-1-hook/activity-capture.mjs:1` | PostToolUse (design) | — | env `ACTIVITY_CAPTURE_ENABLED` | `docs/activity/YYYY-MM/ACTIVITY.jsonl` | **NOT WIRED** anywhere | none |
| `src/layer-1-hook/prompt-capture.mjs:1` | UserPromptSubmit (design) | — | stdin prompt | activity log | **NOT WIRED**; file:11 comment notes uncertainty about the event | none |
| `src/layer-1-hook/session-summary-capture.mjs:1` | Stop (design) | — | ACTIVITY.jsonl | session_summary entry | **NOT WIRED** | none |
| `src/layer-1-hook/memory-dates-check.mjs:1` | pre-commit utility | — | staged `memory/`, `docs/learnings/`, `docs/retros/` for "today"/"recently" | stderr | **NOT INVOKED by `src/layer-4-git/pre-commit.mjs`** (verified line-by-line) | none |
| `src/layer-1-hook/vision-anchor-size-check.mjs:1` | pre-commit utility | — | `docs/VISION_ANCHOR.md` size | stderr warning | **NOT INVOKED by pre-commit.mjs** | none |
| `src/layer-1-hook/risk-classifier.mjs:1` | library | — | path patterns | classifications | n/a (lib) | layer-1-hook.test.mjs |
| `src/layer-4-git/pre-commit.mjs:1` | git pre-commit | — | persona-doc-guard, learning-validator, challenge-response, session-audit.ts | stderr block | PARTIAL — wired only via `axhy-v3/.husky/pre-commit` (thin wrapper). NOT wired in `axhy-cognitive-system/.git/hooks/pre-commit` (verified empty) | none |
| `src/layer-4-git/commit-msg.mjs:1` | git commit-msg | — | staged `docs/learnings/*.md`, message | stderr block | PARTIAL — same | none |
| `src/layer-4-git/pre-push.mjs:1` | git pre-push | — | branch state | stderr | PARTIAL — same | none |
| `src/layer-4-git/post-commit.mjs:1` | git post-commit | — | commit metadata | log | PARTIAL — same | none |
| `src/audit/gaming-detector.mjs:1` | library (called by session-audit.ts) | — | grep over code | findings list | n/a (lib) | gaming-detector.test.mjs |
| `src/audit/learning-validator.mjs:1` | library (called by commit-msg + pre-commit) | — | learning frontmatter, commit message | validation result | n/a | learning-validator.test.mjs |
| `src/audit/persona-doc-guard.mjs:1` | library (called by pre-commit) | — | persona docs, staged diff | allow/block | n/a | none |
| `src/personas/resolver.mjs:1` | library | — | persona configs | resolved persona | n/a | persona-resolver.test.mjs |
| `src/memory-firewall/classifier.mjs:1` | library (storage-hook) | — | content patterns | category | n/a | memory-firewall.test.mjs |
| `src/anti-corruption/audit.mjs:1` | library (test-only entry) | — | CORE_MIND.md content | violations | n/a | anti-corruption.test.mjs |
| `src/doc-drift/auditor.mjs:1` + `session-loader.mjs` | library (test-only entry) | — | doc code refs | drift findings | n/a | doc-drift.test.mjs |

**Layer 2 guardrail server** (`src/layer-2-guardrail/server.mjs:1`, 700 LOC) — exposes the `mcp__axhy-guardrail__*` MCP tools (check_before_*, impact_*, scanner proposals). Reads brain (pgvector via impact-adapter.mjs), writes guardrail-state files. Confirmed live (this audit used `check_before_edit` itself).

**Wired runtime hooks:** 9 PreToolUse/PostToolUse + 1 PostCompact = 10.
**Designed-but-not-wired:** 4 (activity-capture, prompt-capture, session-summary-capture, memory-dates-check, vision-anchor-size-check — 5 if you count the last as designed-and-orphaned).
**Layer-4 git (4 files):** wired only via `axhy-v3/.husky/`. Commits IN `axhy-cognitive-system/` itself skip persona-doc-guard, learning-validator, session-audit entirely.

---

## Section 2 — Cross-hook interactions

PreToolUse on `Write|Edit` fires pre-edit-guard then orchestrator-counter (`.claude/settings.json:6, 32`). PreToolUse on `Bash` fires sub-agent-commit-guard then bash-guard (`.claude/settings.json:14, 23`). PostToolUse on `Write|Edit` runs storage-hook (`62`). PostToolUse on `Read` runs read-tracker (`52`) + phase7c-monitor (`72`).

Findings:

- **Contradiction risk: pre-edit-guard ↔ orchestrator-counter on the same Edit.** Both run before the tool. If pre-edit-guard denies the edit, orchestrator-counter has still incremented the counter (`orchestrator-counter.mjs:1` increments before the tool resolves). A blocked edit consumes one orchestrator slot.
- **Stuck state: `done-guardrail-state.json` has no eviction.** `pre-edit-guard.mjs:25` reads it; if a `check_before_done` writes approval and the session ends without an edit, /tmp lingers across boots. `APPROVAL_WINDOW_MS = 7200000` (shared/config.mjs:38) bounds freshness, but the window is generous; cross-session resurrection is possible.
- **Implicit assumption: read-tracker must land before pre-edit-guard reads read-state.** read-tracker is `async: true` (`.claude/settings.json:55`). Race: Read → Edit could see no read-state. pre-edit-guard treats missing read as "not read recently" and blocks → false positive.
- **Missing reset: read-state NOT cleared on PostCompact.** `post-compaction.mjs:1-194` re-injects context but never writes read-state. Brain has a chunk "Reflex 1: Compact-aware read-cache (2026-05-28)" (id `6ae353e8-bf98-493c-a2b8-d468ea90b793`) describing this exact fix as shipped — I could not find corresponding code in `post-compaction.mjs`. Brain says shipped; code says not. **Drift.**
- **Missing reset: orchestrator-counter NOT reset on PostCompact.** A 6-op session that compacts will block the next Read; bypass works (`[ORCHESTRATOR_EXCEPTION]`) but is friction.
- **Cross-event silent contract drift:** `memory-firewall/storage-hook.mjs` is wired as PostToolUse and only emits stderr (advisory). But `.claude/rules/core-mind.md` says "the memory firewall hook will BLOCK writes containing product terms." Rule = block; code = warn after the fact.

---

## Section 3 — Brain integrity

Brain reachable, real-embedding mode confirmed (`"_embedding_mode": "real"` in every result). Sample queries with diffs:

- **Query "session summary capture stop hook"** → top result is "Phase D" implementation spec (id `1e9e7e35`, ts `1779779678145`). No chunk references the actual file `src/layer-1-hook/session-summary-capture.mjs`. Brain has the design, not the wire-status. Code is unwired; brain does not surface that fact.
- **Query "pre-commit pre-push git hook layer-4 wiring"** → top hit `8e40a637-87fd-49aa-85ca-6b7fb0bc7735` (score 0.68) says *"Layer 4: Git Hooks (UNCHANGED, already built in axhy-v3)"*. **STALE.** Code lives in `axhy-cognitive-system/src/layer-4-git/`; husky wrapper is in `axhy-v3/.husky/pre-commit`; `axhy-cognitive-system/.git/hooks/pre-commit` is empty (verified). Brain conveys "done" while cognitive-system's own commits skip Layer 4.
- **Query "MY_PRINCIPLES self-authored constitutional"** → returns 3 candidate chunks with identical titles "MY PRINCIPLES — what I stand for" at ts `1780032979103` and `1780032946586` (ids `e199fb0f`, `631d92cd`, `dcdbd92b`). **Duplicate ingestion.** Plus the source-file chunk `04ec371b`. Four near-identical entries inflate cost of every principle-related query.
- **Query "orchestrator counter hook lifecycle"** → top hit `f2010e87` says `Wired at .claude/settings.json line 25`. Actual line 32 after subsequent block insertions. Cosmetic — but signals brain has not been re-embedded since file layout shifted.
- **Scan gap (verified in brain-builder.ts:41-48):** `SCAN_DIRS = ['docs']` for axhy-v3; `COG_SCAN_DIRS = ['docs', 'memory/base', 'memory/v3']` for cognitive-system. Retros (`docs/retros/`) are inside `docs/` scan — included. **`src/` is NOT scanned** — every hook docstring, layer-4 file commentary, header comment is unindexed. Brain cannot answer "what does session-summary-capture.mjs do?" from code; only from spec.
- **`docs/learnings/` empty in cognitive-system.** Learnings live in `axhy-v3/docs/learnings/` (verified: 10+ `.md` files). Brain duplicate also visible on "Pattern 2: File Not Re-Read After Context Compaction" — chunks `15165dd5` and `42191546` at near-identical timestamps.

**Brain has at least 5 confirmed stale/duplicate entries** in the small sample queried.

---

## Section 4 — Memory layer integrity

`memory/base/` (38 files) and `memory/v3/` (51 files). Index `MEMORY_V3.md` at `~/.claude/projects/-Users-thotaakshay-eclean-workspace/memory/v3/MEMORY_V3.md` (verified). Universal index `MEMORY.md` is inline in CLAUDE.md include.

Findings:

- **MY_PRINCIPLES stale.** `stat` shows `May 29 02:30:43 2026`. Persona-graph rule (`feedback_persona_graph_route_audit.md`) is `May 30 00:51:39 2026` — 22h newer. `sop_qa_enterprise_walk.md` is dated 2026-05-29 per CLAUDE.md. MY_PRINCIPLES encodes neither principle. Header "Revised as I learn" is not honored mechanically; no hook promotes feedback files to principles.
- **Relative-date violators in `memory/base/`:** grep `"today\|this session\|recently"` returned `MY_PRINCIPLES.md`, `design_decide_before_ask_gate.md`, `design_event_sourced_brain.md`. CLAUDE.md hard rule: "Specific dates in memory, never relative time." `memory-dates-check.mjs` exists to catch this — **NOT WIRED into `src/layer-4-git/pre-commit.mjs`** (verified). Rule has no enforcer.
- **Retros never re-read mechanically.** 5 retros in `docs/retros/` (`2026-05-22`, `-23`, `-26` ×2, `-28`). No code path in `post-compaction.mjs`, no boot script, no session-loader references reading them. Brain DOES index them, so `impact_search` surfaces them on demand — but mechanical boot never pulls.
- **Learnings empty in cognitive-system.** `docs/learnings/` exists but is empty. `src/layer-4-git/commit-msg.mjs:23` greps `docs/learnings/*.md` against staged diff — always empty here, hook always no-ops. Either learnings should live here OR commit-msg should look at axhy-v3 path.
- **MEMORY.md universal index (inline in CLAUDE.md)** includes `sop_qa_enterprise_walk.md` and `feedback_prefer_simpler_routes.md`. Both files exist. Spot-checked 10 links — all resolve. **No broken links in this sample.**
- **Likely duplicate feedback content:** `feedback_anti_gaming_audit.md` and `feedback_letta_deep_read_findings.md` likely overlap on anti-gaming. `feedback_persona_graph_route_audit.md` and `sop_qa_enterprise_walk.md` overlap on multi-layer verification. Not textually diffed here — flag for review.
- **`docs/boot/AXHY_FAILURE_FINGERPRINT.md`** is structured (yaml frontmatter, "Pattern N" sections). `generated: 2026-05-26`, last modified `May 26 22:31:46 2026`. Five days stale — no entries from the 2026-05-28 retro or the 2026-05-30 persona-graph rule have flowed in. No mechanism promotes.

---

## Section 5 — Tool dependency graph

MCP tools live in `src/layer-2-guardrail/server.mjs:1` (700 LOC). Surface as `mcp__axhy-guardrail__*`.

| Tool | Reads | Writes | Stale-state risk |
|---|---|---|---|
| `check_before_edit` | brain (pgvector via impact-adapter.mjs), risk-classifier, intent-validator | `/tmp/axhy-{h}-guardrail-state.json` (HMAC-signed) | Approval expires by timestamp; no eviction on session swap |
| `check_before_plan` | brain, plan-content-auditor | `plan-guardrail-state.json` | Same |
| `check_before_build` | brain (auto impactSearch), surface-scanner | `build-guardrail-state.json` | Same |
| `check_before_done` | quality-gate.mjs, evidence-validator, build-guardrail-state | `done-guardrail-state.json` | Same |
| `check_before_commit` | gaming-detector, learning-validator, brain | guardrail-state | Same |
| `impact_search` | pgvector via field-fanout | none | Brain freshness depends on last brain:build |
| `impact_get` | pgvector | none | Same |
| `impact_activity_search` | activity log | none | Empty (ACTIVITY_CAPTURE_ENABLED=false always, Section 1) |
| `impact_timeline` | brain timeline view | none | Same |
| `approve_scanner_exception` | `docs/scanner-proposals/*.json` | proposals dir | 3 proposals from 2026-05-25 exist; no resolution log |
| `list_scanner_proposals` | proposals dir | none | n/a |

Gaps:

- **No `check_before_read`.** risk-classifier marks `CLAUDE.md`, `CORE_MIND.md`, `.claude/settings.json`, `memory-firewall` etc as HIGH-RISK (`risk-classifier.mjs:3-21`), but reading them is not gated. Boot rule "do not preload full files" has no structural gate — only the consequence (orchestrator threshold).
- **`impact_activity_search` is dead weight** while activity capture is off. Tool slot consumed at tool-list time.
- **Overlapping tools.** `impact_search` (this brain) and `mcp__plugin_claude-mem_mcp-search__smart_search` (claude-mem brain). Different backends, different schemas. CLAUDE.md documents only `impact_search`; AI has to know which to use.
- **No `recent_retros(N)` tool.** Retros are brain-indexed but invisible unless searched by exact words. A dedicated tool would force them into boot context cheaply.
- **No `brain_freshness` tool.** Cannot ask "when was the brain last embedded for file X?"

---

## Section 6 — Trust boundaries

| Resource | Writer paths | Audit trail |
|---|---|---|
| `axhy-v3/` production code | AI via Write/Edit (pre-edit-guard + check_before_edit) | guardrail-state + audit-log.mjs |
| `axhy-cognitive-system/` (this repo's code) | Same path; pre-edit-guard also applies | Same |
| Brain (Railway Postgres) | brain-builder.ts (manual run with `OPENAI_API_KEY` + `FIELD_FANOUT_ENABLED=true`) | None on Postgres side — no audit table of who embedded what or when |
| Memory files (`memory/`) | AI via Write/Edit (memory-firewall storage-hook ADVISES, does not block, despite rule saying BLOCK) | storage-hook stderr only |
| `~/.claude/settings.json` (user-level hooks) | Update-config skill; AI Write/Edit | risk-classifier marks HIGH-RISK; but `dangerouslySkipPermissions: true` in this file means harness will not prompt either way |
| `.claude/settings.json` (project-level) | Same | Same |
| `~/.claude/skills/` (graphify, session-retro, ui-ux-pro-max) | Direct fs writes; **no hook covers this path** | None |
| `/tmp/axhy-{h}-*.json` state files | bash-guard blocks redirects (`bash-guard.mjs:24-30`); HMAC verifies integrity | tampering detected by `verifyState()` |

Bypass paths:

- **`dangerouslySkipPermissions: true`** in `~/.claude/settings.json` combined with `defaultMode: "auto"` — harness skips its own permission prompt. risk-classifier HIGH on settings.json is moot at the harness layer; only the in-process pre-edit-guard catches edits.
- **`node -e` allowlisted** (`Bash(node -e ':*)` in user settings). bash-guard covers python/perl/ruby/cat/tee/sed but `node -e "fs.writeFileSync(...)"` is a clean memory-file bypass.
- **Skills directory unprotected.** `~/.claude/skills/session-retro/SKILL.md` is constitutional behavior (session-end retro). No guardrail covers edits there. AI can rewrite its own retro skill silently.
- **No audit on brain writes.** brain-builder.ts rebuilds the index but does not log a commit-style record of which files contributed which chunks. After 3 rebuilds, you cannot tell which version of `feedback_persona_graph_route_audit.md` is currently embedded.

---

## Section 7 — Token economy

Estimated from CLAUDE.md boot sequence and live observation in this audit:

| Operation | Token cost (approx) |
|---|---|
| Boot step 1: audit script run + report parse | ~1-2K |
| Boot step 2: brain:build console output (assume cached) | ~0.5K |
| Boot step 3: ToolSearch select + tool schemas | ~3-4K (saw similar mid-audit) |
| Boot step 4a: `impact_search("identity reasoning…")` | ~2K |
| Boot step 4b: `impact_search("failure patterns…")` | ~2K |
| Boot step 4c: `get_observations([3354, 3355])` | ~1.5K |
| Boot step 4d: Read MY_PRINCIPLES.md (30 lines) | ~0.5K |
| Boot step 5: full-file fallbacks (often skipped) | 0-15K |
| Boot step 6: handoff NEXT_SESSION + STATUS (~160 lines) | ~1.5K |
| Boot step 7: MEMORY_V3.md index | ~2K |
| Boot step 8: 4 discipline gates acknowledgment | minimal |
| **Total nominal boot** | **~14-18K tokens** |

Per-tool overhead:

- Each Edit: pre-edit-guard reads up to 4 state files + HMAC. Silent on success, ~50 tokens on failure. Real cost is upstream `check_before_edit` (~1-2K of brain context returned).
- Each Read: orchestrator-counter + read-tracker. Silent on success. ~0 token cost.
- Each PostCompact: `post-compaction.mjs` re-injects 4 files. ~6-10K injected after every compact. **High.**

Findings:

- **post-compaction injection is heavy.** MY_PRINCIPLES + boot digest + handoff every compact. Multiple compacts re-flood the same content.
- **MY_PRINCIPLES triplicated in brain → every principle-related impact_search returns 3 copies.** Token waste at retrieval time.
- **`impact_activity_search` + `impact_timeline` consume tool-list tokens at boot for zero current value** (capture is off).
- **Sub-agent dispatch overhead not measured** (no Task fired during this audit). Design ~3-5K brief, 2-10K result.
- **Activity capture would add ~50-200 tokens per Tool call** if enabled. Acceptable but explains the gate.

---

## Section 8 — Identified gaps (ranked)

### BLOCKER

None of the gaps rise to system-failure level. Brain reachable, all 10 wired hooks fire, settings.json valid, no secret leaked.

### HIGH

1. **`memory-firewall/storage-hook.mjs` only warns, never blocks** — but `.claude/rules/core-mind.md` says it BLOCKS product terms. Doc-vs-code contract drift on the most sensitive file. Fix shape: either change rule wording to "warn" or make storage-hook a PreToolUse blocker (`.claude/settings.json:62` is PostToolUse).
2. **Layer-4 git hooks unwired in `axhy-cognitive-system/.git/hooks/`** — verified empty. Commits IN cognitive-system itself (memory changes, hook fixes) skip persona-doc-guard, learning-validator, session-audit. This is the self-protective layer named in `.claude/rules/cognitive-system.md`. Fix shape: install husky in cognitive-system OR symlink `.git/hooks/pre-commit → src/layer-4-git/pre-commit.mjs` wrapper.
3. **`memory-dates-check.mjs` exists but is never invoked.** `pre-commit.mjs` does not import or call it. Hard rule "Specific dates in memory, never relative time" has 3 live violations (`MY_PRINCIPLES.md`, `design_decide_before_ask_gate.md`, `design_event_sourced_brain.md`). Fix: import + call in `pre-commit.mjs` between steps 4 and 5.
4. **`vision-anchor-size-check.mjs` exists but is never invoked.** Same pattern. Fix: same.
5. **Compact-aware read-cache reflex** (brain id `6ae353e8`) is documented as shipped but not implemented in `post-compaction.mjs:1-194`. Brain promises a fix that does not exist in code. Pre-edit-guard still demands re-reads post-compact. Fix: in `post-compaction.mjs`, update `/tmp/axhy-{h}-read-state.json` timestamps for files already in injected context.
6. **Three duplicate `MY_PRINCIPLES` chunks in the brain** (Section 3). Inflates every principle-related retrieval. Fix: brain-compact or de-dup at ingest by content hash.

### MEDIUM

7. **Activity capture trio unwired** (`activity-capture.mjs`, `prompt-capture.mjs`, `session-summary-capture.mjs`). Designed feature dark. Either wire under env-gate OR remove from src to reduce surface confusion.
8. **`docs/learnings/` empty in cognitive-system** but commit-msg hook expects entries there. Point hook at axhy-v3 OR stop expecting cognitive-system learnings. Currently silent no-op every commit-msg.
9. **`AXHY_FAILURE_FINGERPRINT.md` is 5 days stale.** Session retros from 2026-05-28 and persona-graph rule from 2026-05-30 have not promoted into it. No promotion mechanism. Fix: add "fingerprint-promote" step at retro time.
10. **MY_PRINCIPLES not updated since 2026-05-29 02:30** despite two new principle-class feedback files authored after. "Revised as I learn" promise not honored. Fix: session-retro skill nominates principle candidates; founder approves; MY_PRINCIPLES updates.
11. **Retros never re-read mechanically.** 5 retros in `docs/retros/`; brain indexes them; boot does not. Fix: add boot step "summarize last 3 retros via impact_search".
12. **Stale brain entry: layer-4 wiring `8e40a637`** says "UNCHANGED, already built in axhy-v3" — but cognitive-system's own `.git/hooks` is empty. Fix: re-embed or supersede via brain-compact.
13. **read-tracker is `async: true`** (`.claude/settings.json:55`) — race window Read → Edit where read-state has not landed. Fix: drop the async flag (5s timeout fine).
14. **orchestrator-counter does not reset on PostCompact** — forces bypass after every compact. Fix: reset state file in `post-compaction.mjs`.
15. **No audit trail for brain:build.** Cannot tell which file version is currently embedded. Fix: write `brain_build_manifest.json` per build with (file, sha, embed_ts).
16. **`~/.claude/skills/*` unprotected by pre-edit-guard.** risk-classifier patterns do not include `\/\.claude\/skills\/`. AI can silently edit its own retro skill. Fix: add pattern to HIGH_RISK_PATTERNS.
17. **`node -e` allowlisted** in `~/.claude/settings.json` while bash-guard blocks python/perl/ruby/cat/tee/sed — inconsistent bypass surface. Fix: extend bash-guard patterns to cover `node -e .*writeFileSync` and friends.

### LOW

18. **Off-by-some brain chunk** (`f2010e87` says settings.json line 25; real line 32). Cosmetic; rebuilds correct.
19. **`docs/scanner-proposals/`** has 3 entries from 2026-05-25 with no resolution log. Fix: append status field on approve/reject.
20. **Duplicate Pattern 2 brain chunks** (`15165dd5`, `42191546`). Fix: brain-compact.
21. **`SKILL_ECOSYSTEM.md`** referenced under `docs/` but not loaded at boot. If authoritative on which skills exist, boot should know. Fix: include in PostCompact injection or boot step 7.
22. **`prompt-capture.mjs:11`** comment says "Claude Code's hook system may not have a dedicated UserPromptSubmit event" — system reminder list shows `UserPromptSubmit` IS available now. Comment stale; rework or wire.

---

## Coverage caveats (honest)

What I could NOT reach with grep / Read / brain queries alone:

- Live hook firing order under concurrent tool calls (would need runtime tracing).
- Whether `check_before_*` MCP tools actually consume the guardrail-state I think they do (`server.mjs` is 700 LOC; only read first ~120).
- True boot token cost — estimated from CLAUDE.md, did not measure a fresh session.
- Whether a `brain-compact` tool exists and how often it has run.
- Sub-agent dispatch token cost — no Task fired during this audit.
- Memory file textual contradictions across 89 files in `memory/base/` + `memory/v3/` — only spot-checked.
- Whether the 3 brain-duplicate MY_PRINCIPLES entries differ in any meaningful content beyond title (called impact_search only, did not impact_get full content of each duplicate).
- Whether `axhy-v3/.husky/pre-commit` thin wrapper actually fires layer-4 hooks correctly under all commit scenarios (read the wrapper; did not run a test commit).
