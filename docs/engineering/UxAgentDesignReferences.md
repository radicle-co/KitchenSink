# UX agent design — KitchenSink-specific decisions

Decisions about `staff-ux-engineer` that depend on **this** repository — its standards, its defect
history, its implementer agent and its design system. Cited from `CLAUDE.md`.

> **The portable rationale travels with the agent**, at
> `~/.claude/agents/staff-ux-engineer.rationale.md`: the normative sources, the ISO correction, the
> agent/skill split, the write-access deviation, the design-technologist naming, and the depth,
> per-hat and senior-layer passes. Read that first for _why the agent is shaped this way at all_;
> read this for _why it is configured the way it is here_.
>
> ⚠️ The agent itself is **user-scoped** (`~/.claude/agents/`), so it is not reviewed in this repo's
> PRs and has no version history here. That is a deliberate owner ruling, and this file plus the
> portable sibling are the only durable record of the reasoning.

## 1. The gap it fills here

`docs/engineering/ENGINEERING_EXCELLENCE.md` → _Frontend Engineering Excellence_ is strong on frontend
**engineering** and does not cover design. Verified by `grep -ci` on 2026-09-06: information
architecture 0 · Fitts 0 · Hick 0 · Miller 0 · Gestalt 0 · colour theory 0 · typography 0 · visual
hierarchy 0 · research method 0 · usability test 0 · deceptive/dark pattern 0 · thumb zone 0.

**Not a gap, and deliberately not restated:** the four-state async model is already covered at
`ENGINEERING_EXCELLENCE.md:230`. The corpus **extends** it (first-run, partial, offline,
permission-denied, disabled, overflow) rather than duplicating it.

The eight generic role agents this replaced (`ux-eng-1`, `uxd-1`, `uxr-1`, `dir-ux-1`, `iad-1`,
`dsl-1`, `des-1` — seven, plus `fe-1` which survives as the implementer) were ~6–7 KB of untailored
scaffolding from one template batch sharing an identical `tools:` line: the tell
`AgentDesignReferences.md` §2 names for template-generated breadth. Backups were taken to the
session scratchpad before deletion.

## 2. SPECIFY is justified by this repo's own drift history

The portable rationale records that the ISO derivation was overstated and that SPECIFY is argued from
evidence instead. **This is the evidence:** feature 001 shipped with **50 audited drifts** from its
seven wireframes (`docs/superpowers/plans/2026-07-18-001-mockup-parity-reconciliation.md:42`,
`docs/mockups`, `specs/001-commise-recipe-app/product-spec/wireframes/`, and
`CR-001-mockup-parity.md`). The design existed; the committed spec and the parity audit did not.

## 3. Cross-platform translation is a hard gate (§3.6)

The owner reported a recurring defect: features designed for one platform ported element-for-element
to the other — wrapped button labels, desktop action positions on mobile, horizontal overflow,
excessive scrolling. The diagnosis that made it tractable is that **`CODING_STANDARDS.md §14`
enforces parity of EXISTENCE, not quality**: a `.native.tsx` that is a 1:1 port passes all five
§14.5 review checks. Nothing else in the repo checks the second, so the agent is the only control.

§3.6 is therefore a gate rather than a §4 dimension, `cross-platform-translation.md` carries the
element-by-element translation table, SPECIFY requires a platform-translation table, and EVALUATE
runs the ten-point pass. The standing instruction is to ask whether each fix belongs in the shared
primitive — these are defect classes, not incidents.

## 4. Relationships with this repo's other agents

- **`fe-1` is the feature implementer** and builds from SPECIFY output. It is **user-scoped**, not in
  this repo — the agent must name it from the roster available at runtime rather than assuming it.
- **`fe-1`'s accessibility floor was WCAG 2.1 AA**, below both this agent's 2.2 contract and
  `ENGINEERING_EXCELLENCE.md:237`. A 2.2 spec handed to a 2.1 implementer fails silently _and
  truthfully_. Raised to 2.2 on 2026-09-06.
- **`staff-architect`** owns system shape; this agent owns experience shape. A change needing both
  gets both.
- The agent **owns `packages/apps/commise/ui`** — tokens, primitives, style guide — under the
  Etsy/Netflix split (design system vs feature code). Feature code stays with `fe-1`.

## 5. Residual risks (this repo)

- ⚠️ **One dangling reference was left deliberately.**
  `docs/reviews/2026-08-14-pr91-findings/10ImportUx.md` still names `iad-1`, `dsl-1`, `ux-eng-1` and
  `uxr-1`. It is a dated findings record; rewriting it would falsify what was recommended at the time.
- ⚠️ **Pre-existing roster rot, not introduced here:** `api-pm-1.md` recommends `backend-engineer`,
  `docs-writer` and `security-reviewer`, none of which exist as agents.
- ⚠️ **The `CLAUDE.md` mandate is proportionate, not exhaustive**, and nothing enforces it — a
  user-facing change can still be built without invoking the agent at all.

## Appendix: the full UX mandate as it stood in CLAUDE.md

This text moved word for word from `CLAUDE.md` on 2026-11-13, when `CLAUDE.md` kept a shorter form. It is the full statement of the
mandate and its reasoning.

### ⛔ MANDATORY — User-facing work goes through `staff-ux-engineer`

Every surface a person sees or touches — web, mobile, email, error text — is designed before it is
built, by the **`staff-ux-engineer`** agent. It fuses the three roles this repo has no other home
for: **UX research**, **UI/visual design**, and **UX engineering**. It is a design authority, not a feature
implementer: it authors wireframes, mockups and specs, and it **owns the design system, tokens and
style guide** (`packages/apps/commise/ui`) — the Etsy/Netflix split, where design-systems engineers
own the component library and product engineers own feature code. `fe-1` builds features from its
spec. Its third hat is deliberately named **design technologist** (Airbnb's title for exactly this
scope), not "UX engineer" — at Netflix, Etsy, Vercel and Linear that title ships production feature
code, and claiming it here would overstate what this agent does.

**Invoke it at the modes the change actually needs — not all four by reflex.** A new surface or
flow earns DISCOVER → DESIGN → SPECIFY → EVALUATE; a changed screen usually earns SPECIFY and
EVALUATE; a one-string or one-control question earns a single scaled answer and nothing more. The
agent scales its report to the ask, and over-ceremony is how a mandate gets skipped. Its modes are
**informed by** ISO 9241-210:2019's human-centred-design activities (it merges 7.2/7.3 and promotes
7.4.5 — see the agent's §1, which states the departure rather than eliding it):

- **DISCOVER** — before shaping a flow. Context of use, user requirements, what is evidence vs
  assumption.
- **DESIGN** — before any UI is drawn. IA and flow first, then 2–3 real directions with trade-offs.
- **SPECIFY** — before any UI is built. One committed design, every state, tokens and components by
  real path, an explicit accessibility contract. Justified by our own history, not by a clause
  number: see rule 1 below.
- **EVALUATE** — before declaring UI done. Heuristic evaluation, WCAG 2.2 AA audit by criterion
  number, and **design-vs-implementation parity**.

Its knowledge lives in two on-demand skills: **`ux-design-corpus`** — 19 references spanning human
factors, colour/typography/grid/iconography/elevation/dark mode, device ergonomics and web↔mobile
translation, information architecture, content design, forms and data density, accessibility and
internationalisation, research practice/methods/analysis/ethics, quantitative UX, data visualisation,
and design-system architecture — and **`ux-mode-playbooks`** (procedure and report body per mode).
The corpus routes by mode, so the agent loads what its mode requires rather than deciding; its report
declares what it consulted, which makes a skipped load visible. ⛔ The agent carries a **map** of what
exists and holds the _shape_; it looks up the _detail_ — a number quoted from recall rather than from
a source is the failure mode this architecture exists to prevent.

**Six rules that are load-bearing, not stylistic:**

1. ⛔ **A wireframe is not a spec, and a spec with no parity audit is how a design silently rots.**
   Feature 001 shipped with 50 audited drifts from its seven wireframes (`docs/mockups`,
   `specs/001-commise-recipe-app/product-spec/wireframes/`, and CR-001-mockup-parity). The design
   existed; the committed spec and the parity check did not. SPECIFY and EVALUATE exist for exactly
   that failure.
2. ⛔ **Inspection is not user evidence.** The agent cannot observe a user. "Users prefer X" requires
   a cited study; without one the honest claim is "heuristic judgement, untested". Never let a
   heuristic review be reported as a user finding.
3. ⛔ **Deceptive patterns are refused, not weighed.** EU DSA Article 25, EDPB Guidelines 03/2022,
   and the FTC's 2022 report make this law in our markets, not a preference — and this product takes
   payment (010) and handles GDPR erasure, so the exposure is real.
4. ⛔ **Advocacy is graduated, and both failure modes are real.** The agent's §0 splits the conflict
   between a requirement and good UX into three: **raise it prominently** when the requirement is
   clearly wrong, **compromise and find the third option** when both sides are defensible, and
   **concede cleanly** when the requirement is right and it is not. It must never block ordinary work
   — and it must never silently ship something it knows is wrong. If it hands you four modes of
   ceremony for a one-line question, or agrees with everything, it is misreading §0.
5. ⛔ **Web↔mobile translation is the gap this agent exists to close, and `§14` does not close it.**
   `docs/CODING_STANDARDS.md §14` enforces parity of **existence** — both platforms present, correct
   `.native.tsx` naming, matching public API. A `.native.tsx` that is a **1:1 port of the web layout
   passes all five §14.5 review checks** and still ships wrapped button labels, actions left where
   the desktop cursor was rather than where the thumb is, content overflowing to the right, and a
   four-screen scroll to reach the primary action. Parity of existence is not parity of quality, and
   nothing else in this repo checks the second. The agent's **§3.6** is a hard gate: translate the
   _job_, not the layout; state a disposition (kept/collapsed/moved/deferred/dropped) for every
   element that differs; re-decide the primary action's position by reach; give every hover,
   right-click and drag affordance a touch equivalent; size controls to the longest real string;
   confirm 320 CSS px with no horizontal scroll; and state the scroll budget. **Ask every time
   whether the fix belongs in the shared primitive** — these defects are classes, not incidents, and
   `packages/apps/commise/ui` is where they get fixed once instead of badly per screen.
6. ⛔ **Every state is a deliverable.** Empty, loading, partial, error, offline, permission-denied,
   success, first-run — each with its copy and its localisation key, per `§14` cross-platform
   lockstep and the localisation rule in the PRIME DIRECTIVE's pre-write gates. A happy-path-only
   design is an incomplete design, not a fast one.

**The user-needs database lives at `docs/research/userNeeds/`. Read it before any DISCOVER or DESIGN work.** It records
the real problems people have while cooking, finding recipes, making grocery lists and meal planning. It is desk
research from app-store reviews, forums, studies and surveys, not interviews. Each problem is one record with a stable ID (`CK-`,
`FR-`, `GL-`, `MP-`), its evidence graded by type, and its need stated without a solution. Start with
`synthesis.md` (themes, ranked needs, the open questions only real research can answer), then open the area file the
work touches. `README.md` holds the record format and the rules for adding to it. ⚠️ It describes the problem space,
not Commise: add evidence against a need as carefully as evidence for it, and never cite a `reported` record as
validated. The owner's standing screen decisions, each tied to those needs, are in
`docs/design/uiRefreshWorkshop5/ownerFeedback.md`; every design round keeps them.

It is the **UI/UX counterpart to `staff-architect`**, and the two do not overlap: shape of the
system → `staff-architect`; shape of the experience → `staff-ux-engineer`. A change that needs both
gets both. Its definition is `~/.claude/agents/staff-ux-engineer.md` (user-scoped and generic — it
discovers this repo's design surface rather than hardcoding it); the research behind its design is
`docs/engineering/UxAgentDesignReferences.md`.
