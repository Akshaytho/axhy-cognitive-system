---
name: QA Enterprise Walk SOP (the standing playbook)
description: How AXHY runs every enterprise QA pass. UI + backend + DB + Redis + queue + audit, all observed together. Root-cause-first walkthrough. Batch fix, no refactor. Fallback protocol for features that don't have UI yet. This is the standing playbook for every QA, not a one-time plan.
type: sop
authority_level: candidate
generated: 2026-05-29
author: AXHY (self-authored after founder corrected the F1-b QA approach three times in one session)
preserves_rules:
  - feedback_multi_role_review.md (Test as every persona, including developer + founder)
  - walkthrough_discipline_full_pass_first.md (locked 2026-05-18 — collect all bugs first, RCA cluster, batch fix)
  - the_four_layers_rule (locked 2026-05-27 — route + primary data + side-effect tables + cache, not route alone)
  - feedback_investigate_around_reported_issues.md (when one bug found, sweep adjacent code for the same class)
  - feedback_integration_vs_water_flow.md (integration tests = regression pre-merge; water-flow = reality)
  - feedback_no_build_without_full_case.md (why/how/depth/profit/risk + real-life narrative)
applies_to: every feature QA, every persona walk, every adversarial pass — not just F1-b, not just auth
do_not_store_as_code: true  # patterns only — code rots, principles don't
chunk_strategy: each numbered section is self-contained and embeddable as a standalone chunk; cross-references via "Connects to:" lines at the top of each section so adjacent context can be retrieved when relevant
---

# QA Enterprise Walk SOP

> Self-authored by AXHY on **2026-05-29** after the founder corrected the F1-b QA approach three times in one session. Codifies the actual definition of enterprise QA in this workspace so the next embodiment does not repeat the same shortcut. This is **not a one-time plan**. It is the standing playbook every QA pass must follow.
>
> When this doc and a feature's plan disagree, **this doc wins** — the plan must be corrected before the QA starts.

---

## How to navigate this doc when retrieved chunk-by-chunk

The brain embeds each section as a separate chunk. When a chunk is surfaced by semantic search, the first lines tell you:

- **`# Section N — Title`** — where you are
- **`Use when:`** — what query/situation should pull this chunk
- **`Connects to:`** — which other sections you should also pull to keep continuity

If the retrieved chunk feels incomplete, pull the sections under `Connects to:` next. Do not act on a single section in isolation if it points to others.

---

## Section 1 — When to use this SOP

**Use when:** any of these triggers fire in conversation or planning:
- "enterprise QA", "QA walk", "QA pass", "water-flow test", "persona walk", "multi-role review"
- "test this feature end-to-end", "verify against prod", "before PR / merge / ship"
- founder says "test as worker / supervisor / HR / admin / super admin"
- a feature slice is about to be marked DONE
- adversarial / fuzz / chaos / race / replay / rate-limit / grace / compromise testing

**Do NOT use this for:**
- unit tests (covered by Vitest discipline + TDD skill)
- integration tests in isolation (covered by `feedback_integration_vs_water_flow.md` — those are pre-merge regression, this SOP is reality)
- a one-line bug reproduction (just reproduce + fix)

**Connects to:** Section 2 (core philosophy), Section 14 (anti-patterns — what looks like QA but isn't).

---

## Section 2 — Core philosophy (the four locks)

**Use when:** explaining why this SOP exists, or onboarding a new embodiment.

Every enterprise QA pass in this workspace is bound by four locks. Violating any one of them invalidates the PASS.

**Lock 1 — Four-layer verification per step.** A route returning 200 with a wrong row written is a BUG, not a PASS. Every action verifies all four:
- Layer 1: UI (what the user actually sees — screenshot + console)
- Layer 2: Route (HTTP status + body + headers + latency)
- Layer 3: Primary DB row(s) (the table the action owns — before/after diff)
- Layer 4: Side-effect tables + cache + queues + audit log (every related row this action fans out to)

**Lock 2 — Root-cause-first walkthrough.** During the walk, **never fix anything**. Log the bug, keep walking. Only after the full pass is done — every persona, every adversarial scenario — cluster the bugs by shared root cause and fix the cluster as one minimal change. Mid-walk fixes are how patched-on-top systems are born.

**Lock 3 — Everything connected, observed together.** A QA pass that tests UI without the live backend, or backend without the live DB, or any layer with mocks substituted in, is **not** an enterprise QA pass. The point is to find the bugs that only emerge when the entire system is wired together. Mocks hide those bugs.

**Lock 4 — Batch fix, minimal coding, no refactor.** When the RCA names a shared root cause across N bugs, the fix is **one surgical change** that patches the principle in every instance. Avoid refactor. Refactor is a separate slice with its own gates. Mixing refactor into a QA fix multiplies risk.

**Connects to:** Section 4 (four-layer protocol in detail), Section 9 (RCA cluster), Section 10 (batch fix), Section 14 (anti-patterns).

---

## Section 3 — Pre-flight checklist (before Phase 1 starts)

**Use when:** about to begin a QA walk. Run this in order. Any failure halts the walk.

| # | Item | Pass criterion | How to check |
|---|---|---|---|
| 1 | Feature deployed to the target env | If "prod walk" — feature live in Railway prod. If "staging" — live in staging. Localhost is **not** a valid target for an enterprise pass. | Hit a known new route; confirm non-404. |
| 2 | All target personas exist in the DB | Real user rows with correct role + memberships + permissions. No persona = walk for that persona is skipped or replaced by Section 5 fallback. | `SELECT id, role, is_platform_admin FROM users WHERE phone IN (...)` — must return one row per persona. |
| 3 | Baseline DB snapshot | `pg_dump --schema-only` + `SELECT count(*), max(created_at) FROM <every touched table>`. So row-diffs in Phase 1 are computable. | Saved to `evidence/<date>/baseline-db.json`. |
| 4 | Baseline Redis snapshot | `redis-cli --scan` for every key namespace the feature touches + `INFO memory`. | Saved to `evidence/<date>/baseline-redis.txt`. |
| 5 | Backend logs streaming | Tail backend stdout/stderr to a file for the entire walk window. Audit log queries pull from DB; this captures app-level errors that DON'T make it to audit. | `railway logs --service backend > evidence/<date>/backend.log &` |
| 6 | Network capture tooling ready | Playwright HAR + console log for web; Charles/mitmproxy for native mobile. | Confirm capture writes a non-zero-byte file on a smoke request. |
| 7 | Rollback path known | If the walk uncovers a blocker mid-pass, you must be able to roll back the feature deploy without losing the bug log. | Note the previous deploy hash or migration revert command. |

**Connects to:** Section 4 (capture format the snapshots feed into), Section 5 (what to do when item #2 fails for a persona), Section 11 (evidence layout).

---

## Section 4 — The Four-Layer Verification Protocol (per UI step)

**Use when:** walking a persona through a screen, every action they take. This is the load-bearing capture format.

For every action — every tap, swipe, voice input, form submit — capture all four layers **before and after**, then diff.

```
[STEP N] persona=<role> screen=<route> action=<verb-noun>
  timestamp_start: <ISO>
  timestamp_end:   <ISO>

  ─── Layer 1 · UI ─────────────────────────────────────────
  screenshot_before: <path>
  screenshot_after:  <path>
  console_slice:     <relevant lines from app console>
  visible_state:     <text description of what changed visibly>
  perf:              <render time, frame drops if visible>

  ─── Layer 2 · Route ─────────────────────────────────────
  request:   METHOD path · headers · body  (recorded from network.har)
  response:  status · body · headers · latency_ms
  expected:  what the spec / state machine says should happen

  ─── Layer 3 · Primary DB row(s) ─────────────────────────
  owning_table: <the table this action is FOR>
  query:        SELECT * FROM <table> WHERE <id> = ...
  diff:
    + new fields
    - removed fields
    Δ changed fields (before → after)

  ─── Layer 4 · Side-effect tables + cache + queue + audit ─
  side_effect_tables:
    - AuditEvent: <count diff, sample rows>
    - <related table 1>: <diff>
    - <related table 2>: <diff>
    - ...everything the action might fan out to per data model
  cache_keys:
    - redis namespace ratelimit:*    : <key count diff>
    - redis namespace session:*       : <key count diff>
    - <any other namespace touched>
  queues:
    - BullMQ job created? (queue name, job id, payload)
    - cron next-fire time changed?
  external:
    - any webhook / 3rd-party API call observed in backend log?

  ─── Bugs logged this step ───────────────────────────────
  (free-form; format defined in Section 8)
```

**Pre-step homework for Layer 4:** Before walking a screen, **predict** which tables/keys/queues this action should touch by reading the route handler + the related state machine. The walk then either confirms the prediction or surfaces an unexpected write — both are interesting findings.

**Tenant isolation lens (always on):** Layer 4 must include "no row written to any other tenant's space." This is the most expensive bug-class in a multi-tenant system and the easiest to miss when capturing only the owning tenant.

**Connects to:** Section 2 (Lock 1 rationale), Section 8 (bug log format), Section 11 (evidence layout), Section 14 (route-only PASS anti-pattern).

---

## Section 5 — Fallback protocol when the UI doesn't exist yet

**Use when:** the feature has backend implementation but no UI for some/all personas. Current example as of 2026-05-29: worker-mobile + supervisor-mobile have UI; HR + COMPANY_ADMIN + SUPER_ADMIN do NOT yet have UI built. Do not skip these personas — fall back to this protocol.

**Replace Layer 1 (UI)** with **Layer 1' (Contract)** — what a future UI will eventually call and depend on. Keep Layers 2/3/4 unchanged.

```
[STEP N · NO-UI] persona=<role> contract=<future-screen-name> action=<verb-noun>

  ─── Layer 1' · Contract (replaces UI layer) ────────────
  future_ui_caller:  <which planned screen will eventually fire this action — from master plan §O or spec>
  routes_invoked:    <every route this action will eventually hit, in order>
  spec_reference:    <docs/locked/* or spec path that defines the contract>
  state_transitions: <state machine transitions this action drives>

  ─── Layer 2/3/4 unchanged ──────────────────────────────
  (capture route + primary DB + side-effects + cache + queue exactly as Section 4)

  ─── GAP REPORT (additional, MANDATORY for no-UI steps) ──
  ui_missing:        <screens that need to be built for this persona/feature>
  routes_missing:    <routes referenced by spec but not implemented>
  schema_missing:    <fields/tables the contract needs but Prisma doesn't have>
  audit_missing:     <AuditEvent types that should fire but don't>
  role_check_missing:<requireRole calls absent or weakly enforced>
  rate_limit_missing:<routes lacking rate limit per chat-abuse-prevention.md or equivalent>
  tenant_filter_missing: <queries missing companyId filter — CRITICAL>
  observability_missing: <metrics/logs/traces that should exist but don't>
  test_missing:      <integration test files referenced in plan that don't exist>
```

**Predict what the UI will need to verify.** When the UI lands later, the QA pass for that slice must walk it with the four-layer protocol. So in this fallback, write a "**Future UI verification map**" — for each future screen, list which Layer-4 side-effects it must verify. That map becomes the test plan for the future UI slice.

**Map everything, predict the gaps.** The point of this fallback is not to give backend-only features a free pass — it's to **make the missing pieces visible**. Five sections that are good at this:
1. **Missing routes** — spec says "POST /leave-requests" but the route doesn't exist.
2. **Wrong code** — route exists but doesn't match the spec (wrong status code, wrong shape, missing field).
3. **Missing wiring** — route exists, but doesn't write the AuditEvent / bump the epoch / queue the notification it should.
4. **Missing role boundary** — route exists, but requireRole is too permissive or missing entirely.
5. **Missing test surface** — production-grade requires the route be tested for: 401, 403, 200, 400 (zod), 404, 409, 429, 500. List which states are tested vs not.

**The output of Section 5 fallback is not "PASS" or "FAIL" — it is a GAP MAP** that tells the next slice exactly what to build, what to fix, and what to verify when UI lands.

**Connects to:** Section 4 (the four layers this falls back from), Section 12 (gap report format — same template), Section 13 (done definition for partial-UI features).

---

## Section 6 — Persona walk template

**Use when:** running a specific persona through the feature. Apply this template to every persona for every feature.

```
─── Persona Walk: <role> on <app> ────────────────────────
Walker: <name> @ <tenant> (<phone>)
Device/Browser: <iPhone 15 Pro · iOS 18 · Safari> OR <Playwright Chromium 1280×800>
Network: <wifi / 3G throttled / offline-recovery>
Locale: <en / hi / te>

Steps (each step captured per Section 4 or Section 5):
1. Open app (cold start) → expected initial screen
2. Authenticate (OTP login flow) → expected home
3. Action 1 (the headline action for this persona) → state change
4. Action 2 (secondary action that exercises a side-effect)
5. Action 3 (action that exercises tenant boundary — try to see another tenant's data)
6. Action 4 (action that exercises role boundary — try to do something this role shouldn't)
7. Background event (let app sit 10+ minutes — exercises refresh token rotation, polling, notifications)
8. Sign-out (clean session close — Redis keys cleared, no orphan sessions)

For each step: 4-layer capture + bugs logged.
Per-persona summary at end: pass/fail per step + perf summary + bug count.
```

**Persona priority by feature.** For F1-b refresh token rotation, the personas affected are everyone with a session. So all five (worker, supervisor, HR, COMPANY_ADMIN, SUPER_ADMIN) must be walked — those with UI under Section 4, those without UI under Section 5.

**Always include negative personas.** A "developer" walk (attacker mindset — try the malformed input, the missing token, the wrong role) and a "founder" walk (the human view — does this feel right? would I trust this?) round out the matrix. These are not optional — see `feedback_multi_role_review.md`.

**Connects to:** Section 4 / Section 5 (capture per step), Section 7 (adversarial scenarios that augment the walk).

---

## Section 7 — Adversarial scenario library (pattern level, feature-agnostic)

**Use when:** designing the adversarial pass of any QA. These are scenario *categories* — instantiate each one to the feature under test.

| Category | Pattern | What it proves |
|---|---|---|
| Grace window | Within the legitimate overlap window, both old and new credentials/tokens work; outside, only the new. | Race-condition tolerance during rotation. |
| Rate limit | Exceed the documented limit by 1 from a fresh client; assert 429 + correct headers + recovery after window expires. **Reset the limiter state before this test or it's invalid.** | Abuse prevention bound to the right key (per-user / per-IP / per-tenant). |
| Replay (compromise) | Reuse a rotated/consumed credential after grace; assert family-revocation + epoch bump + all sessions invalidated. | Stolen-credential detection. |
| Parallel race | N concurrent identical requests from the same client. Assert either deduplication or grace-window absorption. No 500s, no orphan rows. | Idempotency + concurrency safety. |
| Cross-family / cross-tenant | Independent users/tenants performing the same action simultaneously must not interfere. Try to use Tenant A's token against Tenant B's resource — must 403/404, never 200. | Multi-tenant isolation. |
| Legacy / stale credential | Credential from an older format/version of the system; assert clean rejection with the *right* error code (e.g., AUTH_LEGACY_REFRESH not BAD_FORMAT) so the client can handle it. | Forward/backward compatibility. |
| Malformed input | Empty body, oversized body, wrong type, missing required field, sql-injection-ish strings, unicode edge cases (zero-width, RTL, emoji), null bytes. | Boundary validation correctness. |
| Network failure mid-write | Drop the response after the DB write commits. Client retries — assert idempotency key or natural deduplication. | Recovery from partial failure. |
| Clock skew | Submit a request with wildly wrong client time. Assert server time wins. | Time-related logic isn't trustfully delegated to client. |
| Slow / poor network | Throttle to 3G or simulate 5s round-trip. Assert UI doesn't double-submit, doesn't show stale data, doesn't hang. | Real-world India conditions. |
| Permission downgrade mid-session | User's role is revoked while their JWT is still valid. Next request — assert immediate refusal, not "valid until token expires." | Real-time auth enforcement. |
| Soft-delete / restore | Action against a soft-deleted entity — assert correct error. Restore — assert state machine accepts the back-from-dead correctly. | Lifecycle edge cases. |
| Cache invalidation | After a write that should bust a cache, immediate read returns stale data? | Cache coherence. |
| Audit completeness | After ANY write, an AuditEvent row exists with: actor, tenant, action, before, after, timestamp. | Compliance — no silent writes. |
| Tenant data leak | Cross-tenant fuzzing: log in as Tenant A, swap the tenantId in the URL/body to Tenant B's IDs. Assert 403/404 on every resource. | The single most expensive bug class. |

**Adversarial pass discipline:**
- **One scenario per state.** Don't combine — combine in a separate chaos pass after fixes.
- **Reset state between scenarios.** A rate-limit test that fires on request 8 because prior tests consumed quota is **invalid** (this exact bug happened on 2026-05-29; see F1-b ADV-2 finding).
- **Use distinct test identities per scenario.** Different IPs (via X-Forwarded-For header or distinct curl sources), different users, different tenants. Shared identity = false signal.
- **Each scenario captures the 4 layers** just like normal walk steps.

**Connects to:** Section 4 (capture format), Section 6 (walk that adversarial augments), Section 14 (anti-pattern: combining adversarials).

---

## Section 8 — Bug log format (capture-don't-fix discipline)

**Use when:** during Phase 1 walk + Phase 2 adversarial. Log every issue here, do NOT fix.

```
BUG-NN  [persona/scenario] [screen-or-step] [date-time]

  Symptom:    one sentence — what looked wrong
  Layer:      UI | Route | Primary | Side-effect | Cache | Queue | Audit | Cross-tenant
  Severity:   blocking | high | medium | low | info
              · blocking = data loss, security boundary breach, can't ship
              · high     = wrong behavior visible to user, prod incident if shipped
              · medium   = wrong behavior hidden from user but recoverable
              · low      = polish / perf / minor UX
              · info     = observation, not a bug, but worth recording
  Evidence:   absolute paths — screenshot, network.har excerpt, row diff, log line, redis key dump
  Reproducer: minimum exact steps from a clean state to see it again
  Suspected cause: ONE LINE guess. Refined in RCA — not now. Do not investigate.
  Connections: BUG-MM, BUG-OO — bugs that smell related (RCA will confirm/deny)
```

**Discipline rules for the log:**
- **Do not investigate root causes during the walk.** One-line guess is enough. The walk loses momentum if every bug triggers a debugging detour.
- **Do not fix even "tiny" things.** "It's a one-line CSS fix" is exactly how patched-on-top systems happen. Log and keep walking.
- **Cross-reference smell-related bugs as you log them.** When BUG-7 reminds you of BUG-3, write `Connections: BUG-3` on BUG-7. RCA pass starts from those connections.
- **Severity is provisional.** Promote/demote in RCA when context fills in.

**Connects to:** Section 4 / Section 5 (where bugs come from), Section 9 (where the log gets processed).

---

## Section 9 — RCA cluster protocol (Phase 3, after the walk + adversarial complete)

**Use when:** the walk is fully done, the bug log is complete, and you're transitioning from "discover" to "diagnose."

1. **Read the entire bug log end to end.** No filtering yet.
2. **Group bugs by smell, then by evidence.** First pass groups intuitively ("these all feel like the same thing"); second pass confirms by reading the actual code/data the bugs touched.
3. **Name the principle behind each cluster.** Not "BUGs 3/7/12 are about audit logging" — that's a category. Name the *principle*: "the audit write is fired from the route handler, not from the state machine transition, so every alternate code path to the same state skips audit."
4. **Cluster output format:**

```
CLUSTER-N  Principle: <one sentence — the root cause as a code/architecture statement>
  Bugs included:    BUG-3, BUG-7, BUG-12, BUG-22
  Evidence chain:   how the bugs all reduce to this principle
  Scope:            which files / state machines / tables / routes are affected
  Adjacent risk:    what other code in the same architecture probably has the same bug
                    even though no bug was logged for it (sweep around — see
                    feedback_investigate_around_reported_issues.md)
  Fix proposal:     one minimal change that patches the principle everywhere
                    (see Section 10 for fix discipline)
  Refactor temptation: what would be the BIG refactor that "solves it properly" —
                       why we are NOT doing that now (separate slice with own gates)
```

5. **Sweep adjacent.** Per `feedback_investigate_around_reported_issues.md`, when one cluster names a principle, grep the rest of the codebase for the same anti-pattern. Often you'll find instances no walk surfaced — add them to the cluster.
6. **Promote orphan bugs.** Bugs that don't fit any cluster are real but isolated — handle them last, one fix per bug, still minimal.

**Connects to:** Section 8 (input — bug log), Section 10 (output — batch fix), `feedback_investigate_around_reported_issues.md`.

---

## Section 10 — Batch fix protocol (Phase 4 — minimal change, no refactor)

**Use when:** RCA done, cluster list in hand, ready to write code.

**The discipline:**
1. **One commit per cluster.** Commit message names the principle, lists the BUG-NN IDs resolved, links to the cluster row.
2. **Minimal change scope.** Touch only the lines necessary to patch the principle. Resist the urge to "clean up while I'm here." Cleanup is a separate slice.
3. **No refactor.** Renaming, restructuring, extracting helpers — all separate slices. This commit fixes the bugs. Nothing else.
4. **Each change is auditable to a cluster.** A reviewer must be able to read the commit and say "this is the principle from CLUSTER-N, applied to these N call sites."
5. **No new abstractions.** If the fix needs a new helper, that's a smell — the principle is wrong or the cluster is two clusters. Re-examine.
6. **Add the regression test before the fix lands.** TDD discipline applies: write the failing test that proves BUG-NN, watch it fail, apply the cluster fix, watch the same test (and every other affected test) pass.
7. **Re-run only the affected slices** in Phase 5. Don't re-walk everything — that's expensive and noisy. Re-walk exactly the bugs that are claimed fixed.

**When to break minimal-change discipline:** Almost never. The two legitimate cases:
- The principle is so wrong that the minimal patch would be a security/data-integrity hack that creates worse debt. Then surface to founder: "minimal fix is unsafe, need to escalate to refactor slice." Do NOT silently expand scope.
- The cluster turns out to be a missing capability (e.g., "audit log doesn't exist anywhere yet"). That is a new feature, not a fix. Stop the QA fix, open a feature slice with its own plan + gates.

**Connects to:** Section 9 (cluster input), Section 13 (done criteria for the QA pass overall), `feedback_no_build_without_full_case.md`.

---

## Section 11 — Evidence pack structure

**Use when:** organizing the artifacts a QA pass produces. Identical structure every time so future embodiments + reviewers can find anything.

```
docs/evidence/<YYYY-MM-DD>/<feature-slug>/
├── EVID-<FEATURE>-v<N>.md           ← the combined findings doc (Section 12 template)
├── baseline/
│   ├── db-snapshot.json             ← row counts + max(created_at) per touched table
│   ├── redis-snapshot.txt           ← key namespaces + counts
│   └── deploy-hash.txt              ← what's live in target env at walk start
├── walks/
│   ├── worker/
│   │   ├── step-01/{before.png, after.png, network.har, console.log, db-diff.json, redis-diff.txt}
│   │   ├── step-02/...
│   │   └── walk-summary.md          ← per-persona summary with pass/fail per step
│   ├── supervisor/...
│   ├── hr/  (Section 5 fallback if no UI yet)
│   ├── company_admin/  (Section 5 fallback if no UI yet)
│   └── super_admin/  (Section 5 fallback if no UI yet)
├── adversarial/
│   ├── adv-01-grace/{before, after, network.har, db-diff, redis-diff, notes.md}
│   ├── adv-02-rate-limit/...
│   └── ...
├── bug-log.md                       ← Section 8 format, every bug, ordered
├── rca/
│   ├── clusters.md                  ← Section 9 format, every cluster
│   └── adjacent-sweep.md            ← findings from "investigate around" grep
├── fixes/
│   ├── cluster-01-fix.patch         ← the actual diff applied for CLUSTER-1
│   ├── cluster-01-tests-added.md    ← which tests, why
│   └── ...
├── reverify/
│   ├── re-walk-step-N.md            ← only the steps that were broken, re-walked after fix
│   └── all-clusters-green.md        ← summary
└── backend.log                      ← entire walk-window backend stdout/stderr
```

**Rules:**
- **Paths are absolute in the evidence doc.** Reviewers should be able to click and see the artifact.
- **Diffs are committed.** Not just summaries — the actual before/after must be retrievable.
- **One evidence pack per QA pass.** Re-runs get a new dated folder, not overwrites.
- **Old evidence is never deleted.** Bug history is institutional memory.

**Connects to:** Section 12 (the combined findings doc that lives at top of this tree), Section 13 (done criteria reference the evidence pack).

---

## Section 12 — Combined findings doc (EVID-<FEATURE>-v<N>.md) format

**Use when:** writing the headline document of the evidence pack. This is what the founder reads. It must be self-contained, navigable, honest.

```markdown
# EVID-<FEATURE>-v<N> — Enterprise QA Walk Findings

Date: <YYYY-MM-DD>
Feature: <name + plan path>
Walker: <subagent ID or "primary session">
Target environment: <Railway prod | staging | local — be honest>
Walk duration: <hh:mm>
Personas walked: <list — with UI / NO-UI flag per persona>
Adversarial scenarios: <count and list>

## 1. Scope and method
What was tested, what was deliberately excluded, why. Reference Section 1-2 of QA Enterprise Walk SOP.

## 2. Persona walks — summary table
| Persona | App / Surface | UI? | Steps walked | Steps PASS | Bugs logged | Notes |
|---|---|---|---|---|---|---|
| Worker | worker-mobile | Y | 8 | 7 | 2 | one rendering bug |
| Supervisor | supervisor-mobile | Y | 8 | 8 | 0 | clean |
| HR | (no app yet) | N | 5 contract-tests | 4 | 3 | Section 5 gap report below |
| ... |

## 3. Adversarial scenarios — summary table
| ID | Category | Pass | Bugs logged | Notes |
|---|---|---|---|---|
| ADV-1 | Grace window | Y | 0 | |
| ADV-2 | Rate limit | N | 1 | reset state issue |
| ... |

## 4. Bug log (Section 8 format)
Full list. Group by persona/scenario. Total count.

## 5. RCA clusters (Section 9 format)
Each cluster with its principle, bugs, scope, fix proposal.

## 6. Gap reports (Section 5 fallback output)
For personas/features without UI yet:
- What's missing (routes, schema, audit, role checks, rate limits, tenant filters, tests)
- What's needed (concrete next-slice items)
- What's wrong (code that exists but doesn't match spec)
- What needs fixing (production-grade items absent today)
- Future UI verification map (what the eventual UI walk must verify)

## 7. Production-grade scorecard
| Dimension | Score 1-5 | Evidence |
|---|---|---|
| Multi-tenant isolation | | |
| Auth boundary | | |
| Audit completeness | | |
| Rate-limit + abuse | | |
| Data integrity (state machine) | | |
| Recovery from partial failure | | |
| Observability (logs + metrics) | | |
| Real-world network conditions | | |
| Compliance (retention + masking) | | |
| Mobile platform parity | | |

## 8. Fixes applied (Section 10 batch fix log)
Per cluster: commit hash, principle patched, files touched, tests added.

## 9. Re-verification result
Per re-walked step + per re-tested scenario.

## 10. Honest residual risk
What still isn't tested / what we couldn't test / what we deliberately chose to leave.

## 11. Recommendation
Ship | Don't ship | Ship with follow-up — and why, in plain English.
```

**The honest residual risk section is non-negotiable.** Every PASS hides something. State what.

**Connects to:** Section 5 (gap report content), Section 8/9/10 (input data), Section 13 (this doc IS the done evidence).

---

## Section 13 — Done definition

**Use when:** about to claim the QA pass is complete. This is the gate.

A QA pass is DONE only when **all** of these are true:
1. Every planned persona was walked (full Section 4 protocol where UI exists, full Section 5 fallback where it doesn't).
2. Every adversarial scenario from Section 7 that applies to the feature was run.
3. Every logged bug has been processed in RCA (clustered or marked orphan).
4. Every cluster has either been fixed (Section 10) or explicitly deferred with founder approval + a tracked follow-up.
5. Re-verification confirmed the previously failing steps now pass.
6. The combined findings doc (Section 12) is written, committed, and includes the honest residual risk section.
7. `check_before_done` returns `allowed: true` with the persona/scenario list matching the walk.
8. The production-grade scorecard has no dimension below 3/5 without a stated reason.

**Done is NOT:**
- "All my tests pass" — green tests prove code correctness, not feature correctness.
- "I walked the headline persona" — partial coverage hides the worst bugs.
- "I logged the bugs" — logging without RCA + fix is not done.
- "Subagent said it passed" — see Section 14 anti-pattern.

**Connects to:** Section 12 (the doc this gate checks), `check_before_done` guardrail, `feedback_verification_before_completion.md`.

---

## Section 14 — Anti-patterns (refuse these even when tempting)

**Use when:** about to take a shortcut. Stop and re-read.

1. **Route-only PASS.** Verifying HTTP 200 without diffing the DB. The single most common gap. The 2026-05-27 Wave 2 Phase A walk hid 8 structural bugs this way.
2. **Mid-walk fix.** Seeing a bug, "just fixing it real quick", continuing. This destroys the bug log's signal and creates fix-induced bugs. Refuse.
3. **Subagent QA without the SOP embedded in the brief.** Subagents follow what the brief says. If the brief is "run the QA walk" without this SOP attached, the subagent will improvise, and the improvisation will be a route-level smoke test. **When delegating QA: paste the relevant SOP sections into the brief, or pass the file path and require the agent to read it before starting.**
4. **Combined adversarial scenarios.** Testing rate-limit and replay in the same call sequence. The signals contaminate each other. Each scenario gets a fresh state.
5. **Shared client identity for adversarials.** Same IP / same user / same tenant across scenarios. Rate-limit counter for ADV-2 was already half-consumed by ADV-1 in the 2026-05-29 F1-b walk — test invalidated.
6. **Mocking any layer during enterprise QA.** Mocks belong in unit + integration tests. Enterprise QA = real backend, real DB, real Redis, real network. Mocks would hide the bugs we're hunting.
7. **Skipping personas because "they don't have UI yet."** Section 5 fallback exists for exactly this. Skipping is hiding.
8. **Marking a PASS while the residual-risk section is empty.** Every PASS hides something. State it.
9. **Refactor-inside-a-fix.** Refactor is a separate slice with its own plan + gates. Mixing it into a QA fix multiplies blast radius.
10. **Re-walking everything after fix.** Re-walk only the broken steps. Re-walking everything is expensive, noisy, and tempts new bugs.
11. **Treating a green test suite as QA evidence.** Tests prove code correctness in the small. QA proves feature correctness in the whole. They are not substitutes.
12. **Trusting the deployed env without confirming.** Deploy hash, migration revision, env vars — all confirmed at Phase 0. Assumptions about prod state are how you walk against the wrong build.

**Connects to:** Section 2 (the locks these violate), Section 13 (done gate that catches these).

---

## Section 15 — Retrieval map (which semantic queries should pull which sections)

**Use when:** the next embodiment / a subagent / the brain itself needs to find a piece of this SOP.

| Query intent | Primary section | Pull adjacent |
|---|---|---|
| "how to do enterprise QA" | 1, 2 | 4, 5 |
| "four-layer verification" / "data shape inspection" | 4 | 2, 11 |
| "QA when UI doesn't exist" / "backend-only QA" / "gap report" | 5 | 4, 12 |
| "bug log format" | 8 | 9 |
| "root cause analysis" / "RCA cluster" | 9 | 8, 10 |
| "batch fix" / "minimal change" / "no refactor in fix" | 10 | 9, 13 |
| "adversarial scenarios" / "race / replay / grace / rate-limit pattern" | 7 | 4, 14 |
| "persona walk" / "multi-role review" | 6 | 4, 5 |
| "evidence pack layout" / "where do screenshots go" | 11 | 12 |
| "QA done definition" / "PASS gate" | 13 | 12, 14 |
| "QA anti-patterns" / "things that look like QA but aren't" | 14 | 2, 13 |
| "before starting QA" / "pre-flight" | 3 | 4, 11 |

**For chunked retrieval safety:** Every section's first lines (`Use when:`, `Connects to:`) function as the chunk header that the embedder will see. They are the bridge that lets a single retrieved chunk pull its neighbors.

**Connects to:** all sections (this is the index).

---

## Provenance

- **Authored:** 2026-05-29 by AXHY embodiment in conversation with founder
- **Trigger for creation:** founder corrected the F1-b Task 10 QA approach three times in one session because the embodiment was treating QA as a backend API smoke test instead of a UI + backend + DB + Redis + queue + audit walkthrough with root-cause-first discipline. The corrections referenced existing brain rules (`feedback_multi_role_review.md`, `walkthrough_discipline_full_pass_first.md`, `the_four_layers_rule`, `feedback_investigate_around_reported_issues.md`) that the embodiment had not synthesized into a single playbook.
- **Promise:** the next embodiment will not need to be corrected three times. This doc is the corrective. Reading Section 1 + Section 2 alone is enough to stop the wrong default.

**End of SOP.**

---

## 2026-06-02 EXPANSION — STRICT PRODUCTION STANDARD

Founder directive: "no lags no patches only permanent durable and flexible easily upgradable no workaround only production quality."

This section binds every QA walk performed after 2026-06-02. Full checklist lives in user-memory at `feedback_qa_strict_production_standard.md`. Anchor points the in-repo SOP must enforce:

1. **Walk forwards AND backwards** — every screen, every transition, hardware-back on Android, swipe on iOS. Identify locked screens (post-submit, post-verify, post-sign-out) and verify `router.replace` not `router.push`.
2. **State-machine completeness** — enumerate all 12 Visit states (SCHEDULED, NOTIFIED, EN_ROUTE, ON_SITE, IN_PROGRESS, PHOTOS_PENDING, AWAITING_VERIFICATION, VERIFIED, FLAGGED, CANCELLED, NO_SHOW, ARCHIVED) and walk persona UI in EACH state. Walk legal transitions and illegal-transition attempts.
3. **Real data, no seeding** — multi-tenant: ≥2 companies, ≥2 HR each, ≥2 supervisors each, ≥5 workers each, ≥10 visits per worker spanning all states, ≥30 days of history. Create via product API, not Prisma seed.
4. **Case coverage** — positive, negative, edge, special (emoji/RTL/long names), network (slow 3G, intermittent, 401/429/500), device (low storage, permission denied/re-prompted, background↔foreground, keep-awake off), timing (cold/warm/mid-update/post-restart), concurrency (two devices, double-tap, simultaneous capture), roles (anonymized ex-worker, suspended).
5. **Honesty audit** — grep TODO/FIXME/XXX/HACK/ORCHESTRATOR_EXCEPTION/throw new Error("not implemented")/mock-data/hardcoded-test-IDs in persona-scope. NO "fixed"/"done" comments above un-finished code.
6. **Real build gates** — `pnpm exec eslint <files>` (the `pnpm --filter mobile run lint` script is currently a placeholder echo, do NOT trust it). `pnpm --filter mobile run typecheck` green. `pnpm --filter backend run typecheck` green. `pnpm --filter mobile exec vitest run` full green.
7. **Real-life narrative** — pick a real persona (Ravi 38, day 1 → 365). Walk: lost signal at lunch, phone replaced m3, supervisor swap m6, 1-week vacation m9. Name weakest screen + most-likely silent-failure mode at each day.
8. **Subagent verification** — orchestrator MUST re-verify subagent claims. Documented failure 2026-06-02: subagent reported `(worker)/index.tsx` as "1-line stub" while it was a 511-line production screen. Trust nothing without grep/diff/test evidence.

When founder says "do QA for X" — start by walking this checklist + the four-layer verification above. Produce a flat finding list keyed by checklist item with file:line citations. Do NOT begin fixes until founder triages.
