# 017 ReciMe Parity: rules that are easy to get wrong

These notes moved from `CLAUDE.md` on 2026-11-13, and the Spec Kit warning now points to `CLAUDE.md`. Read them before you work on this feature.

**017 ReciMe Parity** — plan: [`specs/017-recime-parity/plan.md`](plan.md)

A **delta spec**: 47 FRs that merge into eight owner specs (001, 004, 005, 006, 007, 008, 010, 014) rather than
standing alone. Phase 0 overturned three gap-analysis premises — `ABSENT_QUANTITY`, the GDPR library export,
and the Bedrock client all already ship (R-01…R-03).

Four rules that are easy to get wrong here:

- **Design the household boundary (D18) first.** It is the one-way door; priority orders delivery, data-model
  risk orders design.
- **Household role checks go in `household/domain/householdPolicy.ts`, never a route Guard** — the layer
  ADR-0023 ruled on. Three sibling policy modules already establish the shape.
- **The capture waterfall is not idempotent-by-replay.** Each tier commits before the next; a retry resumes at
  the first tier with no row, because ADR-0024's settle is never retried.
- **Retrieval is user-directed only** — no crawl, batch, address rotation or UA spoofing; the extension gets
  `activeTab` and nothing more.

⚠️ Name the feature on every Spec Kit command with `SPECIFY_FEATURE=<NNN>-<name>`: see the Spec Kit paragraph in `CLAUDE.md`.
