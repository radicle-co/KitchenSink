# 015 Publishing Rewards: rules that are easy to get wrong

These notes moved word for word from `CLAUDE.md` on 2026-11-13, and took one later change from main on 2026-12-07.
Read them before you work on this feature.

**015 Publishing Rewards** — plan: [`specs/015-publishing-rewards/plan.md`](plan.md)

Reward publication instead of compelling it. **Specced, planned, tasked — implementation deliberately STOPPED**
(`.forge-status.yml` carries a `stop_line`). 50 FRs, 52 tasks, 0 open markers.

Four things that are easy to get wrong here:

- **The C-004 change it planned now ships WITHOUT it (ADR-0073, owner ruling 2026-10-26).** `visibilityPolicy.ts`
  gains a REQUIRED `hasAvailablePrivateSlot`, so every call site (`create`, `setVisibility`, `clone`, the bulk
  import save) becomes a compile error rather than silently keeping the old behaviour. A free cook's limit is
  `FREE_PRIVATE_SLOT_LIMIT` (ADR-0073 as amended 2026-12-06). 015's own spec, plan and tasks still say a base of 50.
  015's earning half only adds earned slots to that limit; its schedule and ceiling, written for a zero
  start, are decided again when it resumes, with the spec, plan and tasks.
- **`FR-010a` and `FR-010b` pull in opposite directions.** Atomic grant decision vs. publication that must
  never be blocked. They reconcile by separating the _obligation_ from the _grant_ — read `plan.md` §6a before
  touching the service, or you will build a lost-grant path or a permanent over-grant path.
- **The ratchet is a TRIGGER, not a CHECK.** The CHECK version was tested against a live database and
  defeated by lowering two columns in one statement. Any "never decreases" invariant needs OLD-vs-NEW.
- **Recognition (US5/US6) is NOT buildable.** No cook/save telemetry exists anywhere in recipe-service; 008 and
  012 have no code. Only the `standing.port.ts` seam may be built.

⛔ Blocked on: ADR-0073's free limit has shipped (FREE15), so US1–US3 wait only on the owner's stop line (D4a itself is decided); **016's takedown process** for
US4 only; and **008/012** for the recognition half. ⚠️ 016's missing **content licence** is a **pre-existing** product gap,
not a 015 blocker — `001-FR-004`/`FR-005` already ship public read and clone. Only "Written by you" recipes earn
rewards (house rule).
