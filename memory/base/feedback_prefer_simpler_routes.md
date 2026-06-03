---
name: Prefer simpler routes over complex ones when designing
description: When designing any feature or flow, look first for the simpler architectural/temporal pattern (e.g., daily cutoff vs real-time propagation, batch vs streaming, single-actor vs multi-actor coordination). Trade small UX immediacy for large simplification of code + state + edge cases. Default to simple; the complex route must justify itself with a real scenario, not an imagined one.
type: feedback
authority_level: candidate
generated: 2026-05-29
source: founder direction 2026-05-29 during HR A1 brainstorm (session end)
---

# Prefer simpler routes over complex ones when designing

Default to the simpler architectural / temporal pattern when designing features, even when it means small UX trade-offs. The complex route must justify itself against a real-user scenario, not against an imagined "what if they want X immediately."

**Why:** Complex routes (real-time invalidation, immediate propagation, eventually-consistent caches, multi-actor coordination, race-condition handlers) bring permanent maintenance cost — every future change has to respect the complex invariants, and every bug investigation has to consider every interleaving. A simpler pattern (daily cutoff, periodic refresh, batch processing, single-actor coordination) often delivers 95% of the value at 5% of the complexity, and the remaining 5% UX trade is usually acceptable to real users.

Concrete example founder gave 2026-05-29: **HR posts a policy change.** Original design considered: change takes effect immediately for every supervisor/worker. Revised design (locked): change takes effect at **start of the next operational day**. Removed: real-time invalidation, mid-day state migration, in-flight handler edge cases, multi-replica coordination. Added: one cutoff timestamp. Cost to user: maybe a few hours of slightly-stale policy. Acceptable.

**How to apply:** When brainstorming or designing any feature, before committing to the complex route, explicitly ask:

> *Is there a daily-cutoff / periodic / batch / single-actor pattern that gets us most of the way there?*

If yes, propose it as **Option 1 (the simpler one)** with the trade-off named honestly, and the complex pattern as Option 2. Default to Option 1 unless the user's real-world scenario genuinely demands real-time / immediate / multi-actor behavior.

**Trigger words to watch for** in specs, asks, and your own draft proposals:
- "live", "real-time", "instantly", "as soon as", "the moment they X"
- "every X must see Y" (when X is many actors)
- "stays in sync", "must reflect immediately"
- "no stale data"

These often mean someone is reaching for complexity when a simple pattern would do. Surface the simpler alternative before defaulting to streams, queues, websockets, invalidation cascades.

**Especially relevant areas for AXHY:**
- HR Updates and policy changes (locked: daily cutoff per 2026-05-29)
- Schedule / roster changes (next-day effective)
- Rate / pricing changes
- Worker capability / certification updates
- AI rule changes (already follows this pattern via stale-decisions-vanish-48h)
- Anything spec'd as "takes effect when posted" — challenge it; propose next-day default

**Counter-cases where complexity IS justified** (still test against this list):
- Safety-critical (worker safety, incident reporting) — must be immediate
- Money flows that affect the same minute (rare in AXHY today)
- Auth/security state (revocation, compromise) — immediate, per F1-b precedent
- Visit completion / arrival ground truth (operational truth, not policy)

If a feature lands in the counter-case list, complexity is OK. Otherwise, default to simpler.

**Connects to:**
- `feedback_no_build_without_full_case.md` — full case includes "is there a simpler version?"
- `feedback_stale_decisions_section_after_48h.md` — sister rule, same family (time-based cutoff for invalidation)
- `feedback_quality_bar.md` — permanent code, 40-year team — simpler patterns survive longer
- `feedback_ship_then_learn.md` — pre-launch, simpler ships sooner

**Provenance:** Self-saved 2026-05-29 by AXHY embodiment immediately after founder shared the HR policy daily-cutoff example as an explicit "note this" memory request. Saved before session end so the next embodiment picks it up during the HR A1 design-proposal phase.
