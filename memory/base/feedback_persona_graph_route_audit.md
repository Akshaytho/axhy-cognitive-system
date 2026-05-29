# Persona-graph route audit before any QA pass

**Founder rule, 2026-05-30.** Originated in conversation after HR A1 ship (commit
`1edbbfd` workerId contract drift) made the failure mode of per-route auditing
concrete.

## The rule

For any QA pass — especially enterprise QA — the first move is NOT to read
route files one by one. Instead:

1. **Pick the persona under test** (HR, Supervisor, Worker, COMPANY_ADMIN,
   SUPER_ADMIN).
2. **Fetch ALL routes that persona touches in ONE operation** — own routes
   AND every route the persona's data flow crosses into (so HR includes
   `/auth/otp/verify` because HR-created memberships are consumed there; the
   worker invite flow because HR mints those invites; etc.).
3. **Build my own persona-route map from the actual code surface.** A graph of:
   route → role gate → DB tables read → DB tables written → side-effects
   (audit, outbox, notifications, cache) → downstream routes that consume the
   output → upstream routes that feed it.
4. **Diff that map against the brain** (specs, plans, locked docs, prior
   decisions, persona docs).
5. **The diff IS the audit.** Gaps, dead routes, role-gate drift, contract
   mismatches, missing audit writes, side-effects not in spec — all fall out
   before any test runs.
6. **Resolve gaps in this order:** brain (internal) → web research → founder
   (only if I truly cannot decide). Default to deciding, not asking.
7. **THEN run real-prod-DB tests on every persona-graph edge** — happy +
   empty + missing fields + wrong role + wrong tenant + expired token +
   duplicate + concurrent + malformed + zero-rows.
8. **Batch-fix root causes** — never patch one-off. See
   `feedback_root_cause_first_walkthrough_pattern.md`.
9. UI / Playwright QA only after the map is green.

## Why this beats per-route auditing

**Cross-route contract drift is invisible to per-route testing.** Concrete
proof from session 2026-05-29: HR creates `Membership` → Supervisor inbox
reads `Membership.workerId`. Per-route tests on each one passed. The boundary
contract (what `workerId` actually points to — `User.id` vs `Worker.id`)
was broken between them. Caught only by tracing the persona's full data
flow across route files. Fixed in commit `1edbbfd`. Per-route audit would
never have surfaced it.

**Lower token cost.** One grep over all route files + one map ≈ one file's
worth of context for the whole persona. Reading each route file separately =
N file reads, each ~2-5K tokens, all permanent in context. The map is the
distilled signal; the files are the noise.

**Surfaces spec-vs-code conflict explicitly.** Code-as-truth (my map) diffed
against brain-as-truth (spec, plan, locked docs) makes the conflict visible.
Can't pretend they agree. Resolves the two-tier-truth ambiguity at the
*start* of QA instead of mid-test.

**Forces Layer 2 (route) and Layer 4 (side-effects) into one view.** The map
carries audit/outbox/cache/queue edges as first-class. They cannot be
forgotten in test design.

**Persona-walk matches reality.** The system isn't used route-by-route. A
real HR user walks across many route files in one workflow. Bugs hide at the
boundaries between those routes. Persona-walk is the *user's* path; per-route
is the *file's* path. Test the user's path.

## When to use

- **Always for enterprise QA passes** (this is step 0 of `sop_qa_enterprise_walk.md`).
- **Always when a persona's surface is freshly built** (HR A1, Slice 2
  COMPANY_ADMIN, Slice 3 SUPER_ADMIN, Worker MVP capture flow, etc.).
- **Always when a refactor changes multiple route files** in one persona's
  data flow.
- **Skip only** for trivial one-route fixes where no cross-route boundary is
  touched.

## Map structure (template per persona)

```
<PERSONA> route surface — <YYYY-MM-DD> snapshot

OWNED ROUTES (persona's own surface)
  METHOD  PATH                       role         reads                    writes                          side-effects                       consumed by
  GET     /admin/memberships         HR           Membership, User         -                               -                                  admin-web /hr/memberships
  POST    /admin/memberships         HR           Membership               Membership, AuditLog, Outbox    invite email via outbox            /auth/otp/verify (downstream)
  ...

CONNECTED ROUTES (persona's data flows through these)
  METHOD  PATH                       role         HR connection                                            why on this map
  POST    /auth/otp/verify           PUBLIC       HR-created memberships consumed when worker first verifies   HR's invite must work end-to-end
  ...

BOUNDARY CONTRACTS (cross-route fields that MUST agree)
  workerId                  meaning: Worker.id      written by: POST /admin/workers      read by: GET /worker/today, /worker/visits/:id, /admin/memberships
  membershipId              meaning: Membership.id  written by: POST /admin/memberships  read by: /auth/otp/verify, /admin/memberships
  ...

SIDE-EFFECT INVARIANTS
  Every membership create → 1 AuditLog row + 1 Outbox row
  Every leave decide       → 1 AuditLog row + notification fired
  ...
```

## Gap resolution order (when diff finds a problem)

1. **Brain first.** `impact_search` for the route name, persona, table touched,
   contract field. If the brain has the answer, use it.
2. **Web research.** Adjacent companies' patterns (Stripe, Linear, etc.) only
   if brain is empty AND the question is about pattern choice, not
   AXHY-specific product behavior.
3. **Founder.** Only when (a) the gap is a locked-doc conflict, (b) the gap is
   a product decision (not technical), or (c) brain + web both empty.

## Connection to existing rules

- **Extends** `sop_qa_enterprise_walk.md` — this rule is *step 0* of that SOP.
  The SOP's 4-layer verification still applies; this rule defines what to do
  BEFORE the SOP's Layer 1.
- **Complements** `axhy-cognitive-system/memory/v3/feedback_root_cause_first_walkthrough_pattern.md`
  — persona-graph is the surface; root-cause-walk is the fix discipline.
- **Honors** `axhy-cognitive-system/memory/v3/feedback_never_assume_check_entire_codebase_and_docs.md`
  — the persona map IS the codebase scan that rule demands.
- **Honors** `axhy-cognitive-system/memory/base/feedback_anti_gaming_audit.md`
  — by forcing the map to include side-effect tables and boundary contracts,
  it structurally defeats grep-audit gaming.
- **Honors** `axhy-cognitive-system/memory/base/feedback_multi_role_review.md`
  — persona is the unit, exactly as that rule demands.

## What "fetch all routes in one operation" means technically

Not eight separate Read calls. One of these:

- `grep -rn "router\.\(get\|post\|put\|delete\|patch\)" apps/backend/src/routes/` →
  one pass yields every route signature + file:line.
- `grep -rn "requireRole" apps/backend/src/routes/` → one pass yields every
  role gate.
- One `impact_search` for the persona name → returns relevant brain chunks.
- Tree-sitter / `claude-mem:smart-explore` over `apps/backend/src/routes/` →
  one structural view.

Pick the cheapest combination that yields the map. The map is the artifact;
the grep is the means.
