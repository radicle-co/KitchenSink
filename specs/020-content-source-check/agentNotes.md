# 020 Content Source Check: rules that are easy to get wrong

These notes moved word for word from `CLAUDE.md` on 2026-11-13, and took two later changes from main on 2026-12-07.
Read them before you work on this feature.

**020 Content Source Check** — plan: [`specs/020-content-source-check/plan.md`](plan.md)

Before a recipe becomes publicly visible, an automated check reads its text, its uploaded photos and its cited source,
and looks in our own database for the same recipe or source. A recipe skips review ONLY when every part is green;
anything else waits for a staff reviewer (owner rulings, 2026-10-26). The decision is
ADR-0074. Six rules that are easy to get wrong:

- **The hold is part of the READ rule, written once.** One exported Specification, used by `isRecipeViewableBy`, its
  SQL twins and account erasure. A save or publish never fails because of it, and relabelling to `imported_paid` would
  make a false positive permanent. At erasure, an elected private recipe is donated only if it passes; one a person
  has not cleared within 14 days is deleted.
- **"In review" is neither public nor private** (owner ruling). A public one uses no slot. A PRIVATE bulk import is
  usable at once and uses its slot (owner ruling 2026-11-03, `020-FR-003b`). Only going public or on sale waits in review
  unless all green. Editor-made private recipes are not checked. "In review"
  is the one exported `IN_REVIEW_SQL`, read by the cook-facing state and every feature gate (not by the slot count). The cook sees "Checking", then
  "Public" or "In review", with one generic message for every cause. A person's decision always ends review: "Not
  approved" hides the recipe, audience unchanged (ADR-0105), with one appeal and a statement of reasons that
  gives one reason from a fixed list and the reviewer's note. `notYours` is offered only for a PUBLIC match. A draft
  uses no slot and can be used for nothing but editing (`001-FR-003b`). The same
  unchanged content cannot enter review again, and edits keep the queue place.
- **Only the rule-based detectors block**, in the save's own transaction. The model, and every photo signal, only sends
  a recipe to a person. A part the AI did not read, or a quote it could not show, is not green. Neither the cook, a
  timer, nor a curator's grant lifts a hold. The model never sees the cook's statement.
- **A match counts only through a PERSON's own latest decision on the matched content**, by an ordered decision table.
  A copy greens only if it adds no new evidence, and a green is never passed along. A copy of another cook's recipe
  with no shared cited page or ISBN goes to staff. Private recipes are candidates, but no cook ever learns anything
  about another cook's private recipe: one generic note, the same timing, and staff see only the decision.
- **The switch never returns to `shadow`.** The mode is stamped on each outcome, so `paused` keeps old holds and stops
  new ones. A reviewer's clearance names the outcome and evidence it cleared, so a re-check cannot race it.
- **It is a new `SPEND_CALL_SITES` entry under the ONE verification role**, with its own Lambda, queue and DLQ. Its
  ceiling denial is not retried, and its photo read is scoped to its own function by `lambda:SourceFunctionArn`.
  Reviewers are employees, never users. There is no review time target yet; the shadow-mode load forecast is
  information and gates nothing.
