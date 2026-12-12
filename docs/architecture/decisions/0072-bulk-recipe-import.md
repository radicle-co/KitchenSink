# 0072 — Bulk recipe import

- **Status:** Accepted
- **Date:** 2026-10-26
- **Amended by:** [ADR-0073](0073-free-tier-private-slots.md): the free private limit is 15, not 50 (owner ruling, 2026-12-06). Where this ADR says 50 private slots, it means 15. Every other part stands.
- **Amended by:** [ADR-0093](0093-imported-recipes-go-public-only-as-a-commise-written-version.md): §8, §9 and the
  Related work (owner ruling, 2026-11-15). Every user-facing import draws on one import allowance (200 a day on Free,
  1,000 on a paid plan), and test principals have no limit. The cook chooses Private, Public (a Commise-written
  version) or Both at import. A paste never fetches a page. Every other part stands.
- **Amended by:** [ADR-0082](0082-recipes-are-an-open-library-of-facts-cooks-words-and-gated-public-domain.md): §9 and
  its Related work. A recipe whose source is not a public web page can be public as the cook's own "Adapted" version.
  The server looks for a stated licence, never for a missing notice. Two statement kinds are added. Every other part
  stands.
- **Amended by:** [ADR-0077](0077-recipe-rights-label-linked-cards-and-outside-copy-checks.md): §9's statement list gains
  "Adapted in my own words" and "From a family member or friend, with their permission". A family or friend recipe is
  no longer labelled like a paid source. The rest of §9 stands, except that a web import now goes private for any cook,
  using a slot, as ADR-0077 §6 says.
- **Amended by:** [ADR-0089](0089-a-pasted-web-link-sets-the-source-and-a-web-copy-stays-private.md): §9. The web
  statement is the same member a recipe's own `statement` uses, and a recipe from a public web page is private only. The
  exception to ADR-0023 is no longer this route alone: a cook's pasted link sets the same label on
  `POST /api/v1/recipes`.
- **Amended by:** [ADR-0097](0097-a-recipe-has-one-state-model-and-only-commise-changes-a-confirmed-source.md): §9, the Label column of the statement and label table.
- **Amended by:** [ADR-0082](0082-recipes-are-an-open-library-of-facts-cooks-words-and-gated-public-domain.md): §9. A private bulk import is usable at once, and only going public waits for review. So §3 no longer holds a private import in review.
- **Amended by:** [ADR-0101](0101-a-paste-spends-its-import-unit-when-it-is-saved.md): §2, §3 and §8. A `paste` item
  spends its one unit when the import ends in a saved recipe, and a `bulk` item still pays when its lines are first
  sent. The client checks room at paste start and deletes nothing, and the save answers `429 IMPORT_QUOTA_EXCEEDED`.
  The payment CHECK is relaxed for paste items only. Every other part stands.
- **Amended by:** [ADR-0108](0108-a-bulk-import-item-can-state-from-another-person.md): §9. An import item gains a third stored kind, `fromPerson`, saved private and using a slot. Every other part stands.
- **Relates to:** [ADR-0071](0071-paste-matches-are-proposals.md): matching runs as the cook, and a paste match is a
  proposal. [ADR-0070](0070-catalog-ranking-head-noun-and-defaults.md): defaults serve imports and are never selected
  for the cook. [ADR-0024](0024-llm-spend-ceiling-reserve-then-settle.md): the one spend pool, and the exception this
  path takes to its retry rule. [ADR-0026](0026-two-engine-ingredient-parse-pipeline.md): the two-engine parse.
  [ADR-0045](0045-ingredient-lookup-and-unresolved-foods.md): no food names in the recipe database.
  [ADR-0023](0023-curator-declared-provenance.md): who can declare `imported_public`, and this route's exception.
  [ADR-0057](0057-editor-device-draft-and-outbox-format.md): the device draft's format is a one-way door.
  [ADR-0058](0058-never-published-drafts-record-no-version.md): a draft records no version.
  [ADR-0039](0039-database-role-split.md) and [ADR-0035](0035-schema-stacks-decoupled-from-service-deploys.md): new
  tables, their grants and their expand-first migrations.
  [ADR-0014](0014-service-owned-api-contracts.md): the service owns the wire contract.
  [ADR-0073](0073-free-tier-private-slots.md): a free cook's 50 private slots, and the import's out-of-slots pause.
  [ADR-0074](0074-content-source-check.md): every imported recipe is checked and sits in review until approved.

## Context

A cook who moves from another app brings hundreds of recipes at once. The single-paste editor flow (ADR-0071) asks the
cook about each food that is not a confident match. That is right for one recipe. For five hundred it is not, so the
owner asked for three ways to match a bulk import: save the open lines as written, pick the best match, or review each
recipe in a wizard.

Four facts from earlier decisions shape the design.

1. **Matching must run as the cook.** Food search is made as the caller or not at all (ADR-0071 §1). The parse worker
   holds no caller credential, so nothing can match in the background. Someone with the cook's token has to drive each
   step.
2. **A parse job lives one day.** `PARSE_JOB_TTL_HOURS` in `parseJobs.service.ts` is the authority. A wizard over five
   hundred recipes can take longer than that, and a job's match rows are deleted with the job.
3. **Verdicts land from the worker, by key.** The review gate writes a verdict under its verification key, not under
   any import row. Anything that wants to know "did something change?" must read the verdicts, not a counter that
   recipe-service bumps.
4. **"Flagged" depends on a verdict that can still be on its way.** A stored flag is wrong the moment the verdict
   arrives.

The design left four questions open: the route, the daily allowance, visibility and attestation, and the spend
ceiling. The owner ruled on all four on 2026-10-26. Those rulings are part of the decision below.

## Decision

### 1. The route is `/api/v1/import`

The owner chose the singular `/api/v1/import`. The resources are:

| Method | Path                                    | Purpose                                                    |
| ------ | --------------------------------------- | ---------------------------------------------------------- |
| `POST` | `/api/v1/import`                        | Create a bulk import from the recipes the client sends     |
| `GET`  | `/api/v1/import/{importId}`             | Read the import: items, match lines, flags and `version`   |
| `POST` | `/api/v1/import/{importId}/advance`     | Do the next bounded step of work, as the cook              |
| `POST` | `/api/v1/import/{importId}/items/{ord}` | Record the cook's choices on one item (wizard and flagged) |

- `importId` is a UUID (every recipe-service id is) and is parsed as one at the boundary. Spec 004's task list names
  `/api/v1/import/{url,instagram,text}` for its single-recipe channels. None of those words can parse as a UUID, so a
  later channel route and the import read can never shadow each other.
- The server receives recipes, not an archive. The client reads the export file and sends one structured recipe per
  item. The contract is zod in recipe-service (ADR-0014).
- Spec 017's library migration has not been confirmed as this resource. Its contract carries that as an open question
  for the owner.

### 2. The client drives the work in bounded steps

Each `advance` call does a bounded amount of work for the import, as the calling cook, and returns the import view.
One call does four kinds of work:

- It creates a parse job for the next items.
- It asks for matches on parsed lines, through the same matcher ADR-0071 §4 uses.
- It takes match snapshots (§4).
- It saves every item that is ready (§3).

The batch size is a constant. The builder sizes it so one call fits the request budget, the way ADR-0071 §6 bounds the
matches request.

- With no client calling, nothing runs. A cook who closes the app pauses the import, and the next `advance` resumes
  from the stored state.
- Each import view carries a `version`. It is a digest of what the view was built from, including the verdicts it
  read by key. Nothing stores it and nothing bumps it. The client compares it with the last one to tell whether the
  view changed.
- `advance` is safe to repeat. An item already saved is not saved again, and an item that already spent its allowance
  unit does not spend another (§8). That is what makes a restart free of duplicates (017 FR-017).
- The parse job an import creates admits no unit of the editor's ingredient-list paste (`createPrepaid` in the
  blueprint). The import pays for its items on the `bulk` channel (§8).

### 3. Each recipe is saved once, published, and sits in review until it is approved

Owner ruling, 2026-10-26: "Users upload, they review food matching, then the recipes are published according to the
private or public setting the user chose when they started the upload and sits in review and not visible (except to
the user) until they are approved (while review is private it is not a private slot since users can't share or add
private recipes to collections or use the recipe with meal planning, cooking mode, shopping lists, and all other
features - like drafts)."

When an item is ready (`isReadyToSave`), which is after the cook's match review, the server saves its recipe one time,
**published**, with the visibility the cook chose (§9). It is never saved as a draft. Every line keeps what the source
said: the raw source line, the measure the source printed and the ingredient phrase, the three facts
`transcriptionCarryForward.ts` carries. Each line is bound or kept as written by `bindingOf` (§7). The item records the
recipe it created, so a repeated `advance` sees the item as done.

- **Every imported recipe is checked, public or private** (ADR-0074 §3a). It shows "Checking" to the cook. If every
  part is green it goes straight to the visibility the cook chose; otherwise it waits "In review" for a person. Not
  every import waits for a person (owner confirmation, 2026-10-26). Until it is approved it is
  visible only to the cook and has the same restrictions as a draft (spec 001 FR-003b): no collections, meal plans,
  cooking mode, shopping lists or AI assistant. A public one in review uses no slot. A private one **holds its slot
  from the save until a person checks it**, and the screens say so (owner ruling, 2026-10-26, ADR-0073 §11).
- **On approval**, a public recipe becomes public, and a private one simply stays private, in the slot it already
  holds.
- Because the save publishes, the recipe records its first version then (ADR-0058).
- **A recipe with no ingredient line or no step is refused** (owner ruling, 2026-11-11). Nothing in the import adds a
  line or a step, so such a recipe cannot be finished here. It shows in the list as not importable, with its reason
  (`noIngredients` or `noSteps`). It is never paid for, parsed, matched or saved, and it uses no allowance. The rule is
  the content half of the publish policy, asked once through `unmetContentRequirements` (`publishPolicy.ts`). The
  refusal is a fact stored on the item when it is written (`recipe_import_items.refusal`, migration 0078), because the
  queries that pay for, parse and match items must leave it out in SQL. A replace with a fixed recipe clears it, and a
  replace with an emptied recipe sets it, even on an item that already paid (the unit stays spent). A refused item is
  terminal: the view counts it under `refused`, and `received` counts only the items still waiting to move on. `total`
  is every item that arrived.
- **A recipe that lacks a cuisine, servings or times waits in the import** (lead ruling, 2026-11-11, and owner ruling,
  2026-11-11). Publish needs a cuisine, and the create route needs servings and the prep and cook times. Only the
  curator's public-domain text is exempt from the cuisine, and the import never sets it: a web statement is a web copy
  (ADR-0089 §5). Another app's export often states none of them. The import does not make one up: no default
  cuisine, no "1 serving", no "0 minutes", no cuisine picked by the AI, and no draft save. The item is listed under
  "Needs a cuisine" (`needsCuisine`), "Needs servings" (`needsServings`) or "Needs times" (`needsTimes`), in that
  order, after "Needs your statement" and the visibility, and before the slot pause. The cook gives each in the wizard
  or in the batch choices (additive `cuisine`, `servings`, `prepTimeMinutes` and `cookTimeMinutes` fields, with the
  create route's own bounds), and it replaces the file's for that recipe. The next `advance` then saves the recipe
  published.
- **Each value is the cook's choice, else the file's, else absent.** An absent value holds the item, and a stated `0`
  never does: zero minutes is a fact. Times are complete only when prep and cook are both known, so a file that states
  only a total holds until the cook gives prep and cook. The total is the file's total when it states one. Otherwise it
  is prep plus cook. A sum past the create route's ceiling (`INT4_CEILING`) is a times gap too, because the total
  column could not hold it, and the choices schemas refuse prep and cook that sum past it. The step shows these resolved values (`servings`, `prepTimeMinutes`, `cookTimeMinutes`,
  `totalTimeMinutes`), so the wizard shows what the save will send.
- **An item the save cannot save is held, never re-queued.** The save asks the item list's own rule
  (`importItemIssueOf`), in its order, before it reads the matches. A save gap and a refused visibility each hold the
  item. The hold records the item's `decision_rev` in `held_at_rev` (migration 0076) and WHY it was held in
  `held_reason` (migration 0082): `item`, `unreadable`, `visibility` or `createRefused`.
    - Every decision of the cook moves `decision_rev`, so the next decision releases any hold by itself.
    - A `visibility` or `createRefused` hold also records the cook facts it was judged under in `held_cook_key` (the
      principal kind, the containment and the plan). The save candidates leave such an item out only for a cook with the
      same facts. So an upgrade or a containment change brings it back with no decision, and if it is still refused it
      is held again under the new facts.
    - Which reasons record a cook key is one constant in code, `COOK_DEPENDENT_HOLD_REASONS`, and the save candidates
      read it. The 0082 CHECK states the same sets in SQL, because a migration cannot import code. So a new
      cook-dependent reason needs a new migration as well, and the LOCAL e2e that loops over every reason fails until
      that migration exists.
    - A recipe with no line or no step is refused at upload. One that reaches the save all the same is held for its
      refusal (`item`), and the defect is logged once. A payload this build cannot read is held as `unreadable`, and
      logged once. That is the one matched item the cook may replace: a different recipe reopens it, back to `received`
      with its snapshot dropped and a new parse generation, and its unit un-spent, so the next `advance` pays it again
      (review of #261: every reopen is a new LLM parse against the shared ceiling, so one unit must not buy unlimited
      re-parses). Every other matched item stays locked.
    - A refusal from the create path that the check did not predict is held as `createRefused`, and an unpublishable
      one is logged once as a defect.
    - A save that fails for a cause no rule recognises is retried, and counted in `save_failures` (migration 0084). After
      `IMPORT_SAVE_FAILURE_CAP` (5) failures in a row it is held as `createRefused`, and the hold is logged once. Every
      write that moves `decision_rev` sets the count back to 0, so a decision of the cook starts it again.
    - The issue the list shows is derived at read time. A refusal comes first. Last of the holding reasons,
      `saveRefused` is read from the hold: it shows only for an `unreadable` or `createRefused` hold that still applies to
      the cook asking, so a hold whose cause is gone, or one the cook can see the cause of, never shows it.
- The import still binds nothing in the background and never chooses a visibility for the cook.
- **A pasted recipe is a one-recipe import through this route** (owner ruling 2026-11-15): it spends one import allowance like any other recipe. A link or a video import is not built yet.
    - **PR C reads `view.allowance` and shows an immediate refusal.** For a bulk file, waiting for the allowance is the
      design: `POST /import` answers `201` and `advance` answers `200` with `waitingForAllowance`, and the file resumes
      after `resetsAt`. For a single paste that wait is wrong. The cook is looking at the screen, so the client reads
      `view.allowance` after the first `advance` and, when the item is unpaid, shows a refusal at once with the reset
      time (FR-022's "distinct, machine-readable refusal carrying the time more room opens"), and deletes the import.
    - **A paste's `matchMode` is `review` or `keepAsWritten`, never `bindBest`.** A paste match is a proposal that the cook
      reviews and binds (ADR-0071, DD31), so a paste never auto-binds. `bindBest` is for a bulk file the cook chose to
      trust.

### 4. Match lines are snapshotted, because parse jobs expire

The first read of a line's match copies what the import needs into its own rows:

- the line digest, the parsed phrase and the measure.
- the proposed food id, with its tier, rung and margin.
- the candidate ids, each with its `isDefault` mark.
- the verification key.

The import then reads these rows, not the parse job. So a job that expires does not erase a wizard that is still
open.

- The snapshot holds food ids and never food names (ADR-0045). Names come from food at read time, as the caller.
- The verdict is NOT snapshotted. It is read by the verification key on every view, so a verdict that lands after the
  snapshot still reaches the line.
- The import's tables are user data. Account erasure deletes them, and they join the erasure-sweep coverage guard. The
  test-principal purge deletes them too. Grants come from the owner's default privileges (ADR-0039), and the migration
  is expand-first (ADR-0035).

### 5. Who bound a line is stored: `ingredients.bound_by`

A new nullable column on `ingredients` records who bound each line. Its values are a closed set, owned by
`BOUND_BY_VALUES`. It is declared once in `@kitchensink/recipe-core`, because the wire schema is built from it, and
`recipes/domain/bindingOriginCarryForward.ts` re-exports it for the carry-forward rule:

| Value      | The line was bound by                                                                  |
| ---------- | -------------------------------------------------------------------------------------- |
| `exact`    | A confident exact-name match                                                           |
| `curated`  | A confident curated mapping                                                            |
| `review`   | A confident match the review gate verified, or a remembered match                      |
| `default`  | The seeded default, in a mode where defaults bind (`keepAsWritten`, or Save and leave) |
| `autoBest` | "Pick the best match for me": the shown proposal, else the first candidate             |
| `cook`     | The cook's own pick                                                                    |

- A line kept as written has no food, so `bound_by` is NULL.
- The column's SQL constraint is parity-tested against `BOUND_BY_VALUES`. Adding a value is a migration and a contract
  change, so the set is a one-way door for stored rows.
- `bound_by` is carried forward by IDENTITY, and the identity is the food alone (`carryForwardBinding`). Editing
  `2 cups` to `3 cups` keeps the origin. Choosing a different food makes the line `cook`. A line's `import_line_id` is
  carried the same way, and cleared on a food change unless the rebind command passes it on purpose. This rule is
  separate from the transcription rule, whose identity is the whole judgement (food, quantity and unit).
- The column is written only by the save path, from the rule above. A client never sends it.

### 6. "Flagged" is a third mapping over `identityReadingOf`

ADR-0071 §9 has two mappings over the one verdict classifier: the paste view (`matchStateOf`) and a saved line's
badge. Bulk import adds a third, `importFlagOf`, for a line the import BOUND without the cook in front of it. It is
derived at read time and never stored.

| Reading                                                    | Flag       |
| ---------------------------------------------------------- | ---------- |
| `agree`                                                    | `clear`    |
| `unasked`, with the review still owed                      | `checking` |
| `unasked`, with the review refused, given up or never sent | `flagged`  |
| `contradict`, `doubt`, `hedged`, `abstain` or `unreadable` | `flagged`  |

- A flagged line suggests the default candidate. It suggests nothing for a line already bound to that default.
- The review input is this module's addition to the blueprint's one-line mapping. Without it, a review that never
  comes reads `checking` forever, which ADR-0071 §9 forbids.

### 7. The three modes, and when an item is ready

`bindingOf` (`importBindingPolicy.ts`) decides each line. A cook's decision always wins, including "keep this as
written". A confident match binds in every mode. A skipped item keeps its open lines as written.

- **`keepAsWritten`** (Save lines as written). Open lines are kept as written, and a `default` line binds its default
  candidate. Ready once matched and no undecided line is still `checking`, or once the match is older than a wait.
- **`bindBest`** (Pick the best match for me). Every open line binds its top match as `autoBest`. Ready once matched.
- **`review`** (Let me review each). The cook ends it, not a clock. An item is ready in two cases. The cook has no
  open line on it, or the cook closed the wizard with Save and leave. Save and leave binds defaults only on items the
  cook never went through.

**An item headed public also waits for the source check's rule-based detectors, and for nothing else of it** (spec 020
FR-024, ADR-0074 §2). It follows from two facts: ADR-0074 lets only the rule-based detectors block, and the owner
ruled (2026-10-26) that the lookup in our own database never runs in a request. They run inside `advance`. A
`detected` item is not saved. It waits for the cook to keep it private (it is then "not approved", and needs a free
slot), skip it, or stop the import. Every other item is saved published (§3), and its AI check and the lookup in our
own database run after the save, keyed by the saved recipe. Readiness never
waits for the model or the lookup, because neither can block, and the lookup never runs in a request.

The builder made three choices where the blueprint was silent. They are recorded so nobody re-decides them by accident:

- **The wait for a `checking` line is a parameter.** `isReadyToSave` takes `checkingWaitMs`. The blueprint named `CHECKING_WAIT`
  but gave no number, and the module does not invent one. The constant is owed where the module is wired.
- **The flag policy reads the review state** (§6).
- **In `bindBest`, a `default` line binds its TOP candidate as `autoBest`**, not its default candidate as `default`.
  The ruling says "binds every top match", and a default is a suggestion, not a match. The default sits first in the
  list (ADR-0070), so the food is usually the same and only the origin differs. The pinned test names this reading.

### 8. Bulk import draws on the one import allowance

Owner ruling, 2026-11-15: every user-facing import, paste included, uses one import allowance. Test principals have
no limit. This replaces the separate paste and bulk allowances that stood here. The one allowance is 200 a rolling day on Free
and 1,000 on a paid plan, where superusers and VIPs count as paid (owner ruling, 2026-11-15).

- **Import: 200 recipes a rolling day on Free, 1,000 on a paid plan**, one unit per recipe (owner rulings, 2026-11-11
  and 2026-11-15). The plan is read once, through `isPremiumPrincipal`. The plan decides the limit at the first send of
  a line.
- **A test principal has no limit** (owner ruling, 2026-11-15, verbatim): "if this is for testing, then there are no
  limits. IF this is for user-facing behavior, then one pipeline, one allowance." Every scope carries the principal's
  kind (ADR-0040). A test principal is stated with `TEST_PRINCIPAL_ALLOWANCE_LIMIT` (the int4 ceiling, so the view's
  `allowance.limit` stays a number the contract can carry) and is always admitted. The unit is still written to the
  ledger and `allowance_spent_at` is still stamped, so `advance` stays safe to repeat and the one pipeline runs end to
  end. The pool users the e2e, Playwright, Maestro and k6 tiers sign in as are test principals.
- Every import is counted in the one ledger, `import_allowance_events` (migration 0058), under the per-user advisory
  lock. The ledger records the channel (`bulk`, `paste`) on each row. The window is the trailing 24 hours that
  `importAllowancePolicy.ts` defines.
- **The editor's ingredient-list paste draws on the one allowance too.** `ParseJobsService.create` takes the verified
  principal and admits one unit on the `paste` channel with the principal's plan (`isPremiumPrincipal`) and kind, so a
  paid cook's paste is admitted past 200 and a test principal's paste is never refused. Its refusal is still `429
IMPORT_QUOTA_EXCEEDED` with `details.resetsAt`. The `channel` column is attribution only: every channel's rows are
  counted against the one limit and pruned at the one window edge, and `advance` still never answers the refusal. The
  table did not change, so there is no migration, and the `paste` rows already stored count like any other.
- An item spends its unit at the first send of its lines for parsing, because LLM spend starts there. The item
  records that it paid, so a repeated `advance` or a re-created parse job never charges it twice.
- **A file of any size is accepted** (owner ruling, second round). There is no per-file cap. A file larger than the
  room left today imports what fits, and the rest follows as room frees up.
- An `advance` that reaches the allowance does the work it can still pay for and answers the import view as usual. It
  never answers `IMPORT_QUOTA_EXCEEDED`, which today is only the editor's ingredient-list paste's refusal. The view's
  `allowance` carries the cook's limit, what the window used, and `resetsAt`. Each item still unpaid shows
  `waitingForAllowance`. The next call after `resetsAt` resumes the import.
- **Unpaid storage is capped per cook, and a file's size is not.** The routes are public to any signed-in account, and an
  unpaid item waits up to 30 days for the purge, so one account could fill the database at the write throttle. A cook may
  hold `IMPORT_MAX_UNPAID_BYTES` (64 MiB) of recipe text in items that have not spent a unit, across all their imports. It
  is measured from the stored generated column `payload_bytes` (migration 0089) and checked in `upsertItems` under the
  cook's allowance lock. Past it the request is rolled back with `IMPORT_STORAGE_FULL` (`409`, not `413`: a client halves
  its chunk on `413`, and a smaller chunk does not help here). A request that shrinks or keeps what the cook holds is
  never refused.
- `importAllowancePolicy.ts` counts every channel's rows against the one limit, set by the cook's plan.

### 9. Each recipe carries its own source statement, and the statement sets its provenance

- **The per-recipe statement has two forms** (owner ruling, second round). "I wrote this" needs no citation.
  "From a source" needs a citation. With it, the cook says whether the source is public (a public web page) or
  private (a book, or a paid site). One statement for a whole file is not the per-item attestation of 004 FR-014a
  and 016 FR-014. 017's portability contract already says bulk import is not a side door around it.
- **A recipe without its statement stays in the import, not in the library** (owner ruling, 2026-10-26). It is listed
  under "Needs your statement", uses no slot, and cannot be published until the cook gives the statement. It is kept
  as long as the import's working data: purged 30 days after the import's last `advance`, which covers an import the
  cook finished and one they abandoned.
- **The purge runs on the band drain's 15-minute tick** in recipe-workers (`purgeFinishedImports`), beside the
  parse-job sweep. It adds no Lambda, no schedule rule and no NAT consumer, so ADR-0004, ADR-0060 and ADR-0061 apply
  unchanged. Its clock is `recipe_imports.updated_at`, indexed for it (migration 0066). It deletes 3 imports per
  statement, oldest first, and stops after 20 seconds of the Lambda's 60. Each statement is its own transaction with a
  5-second lock timeout. If a statement waits that long for a lock, for example a cook's lock on a saved ingredient, the
  purge rolls it back and stops until the next tick. Any other failure fails the tick. Each sweep runs even if an earlier
  one failed. The import row goes, and its items and snapshot lines go with it by
  cascade. Every saved recipe stays with its ingredients and `bound_by`, and the ingredient's `import_line_id` becomes
  NULL. The allowance ledger is not touched and nothing is refunded. The purge takes its rows `FOR UPDATE SKIP LOCKED`,
  so it skips an import that a cook's transaction holds and does not delete it under them. If the band drain fails,
  the tick still runs the sweeps, and then it fails with the drain's error. Every tick publishes the age of the oldest
  import, before the purge deletes anything, and then the purged count, both with `Stage` (ADR-0062). If that age is a day past the 30-day bound,
  `BulkImportPurgeBehindAlarm` fires.
- **The import sets the provenance label from the statement:**

    | Statement                            | `sourceType`        | Visibility the policy allows                      |
    | ------------------------------------ | ------------------- | ------------------------------------------------- |
    | I wrote this                         | `user_created`      | Public. Private needs Premium or a free slot.     |
    | From a public web page, with its URL | `imported_public`   | Private only. Needs Pro or a free slot (ADR-0089) |
    | From a book, with a citation         | `imported_physical` | Private only. Needs Premium or a free slot.       |
    | From a paid site, with a citation    | `imported_paid`     | Private only. Needs Premium or a free slot.       |

- **This is an exception to ADR-0023's curator-only rule for `imported_public`.** On `POST /api/v1/recipes` only a
  principal holding the curator grant can DECLARE `imported_public` with its `source`. On the bulk import route the
  cook's own statement sets it, and the stored statement and citation are what back the label. A cook's pasted web link
  (`statement` on `POST /api/v1/recipes`, ADR-0089) sets the same label in the same way. ADR-0023 names the exception. `imported_paid` and `imported_physical` are set the same way, from the statement, and stay
  undeclarable on `POST /api/v1/recipes`.
- **The cook chooses Private, Public or Both** (ADR-0093 §2). Public means a Commise-written version, and Both keeps
  the private copy beside it. If the rewrite cannot run, only Private is offered. Until the Commise-written version
  ships, the table above stands for the cook's own copy. The import flow asks once for the whole import, and the review wizard
  can change it per recipe, the way the editor's visibility field does. The visibility policy (`visibilityPolicy.ts`)
  decides whether each choice is allowed for that recipe's label, as the table shows. The cook's copy of a recipe whose
  source is not a public web page cannot be public. That is FR-014a's own rule. Its public form is the Commise-written
  version (ADR-0093).
- **A free cook has 50 private slots** (ADR-0073). Every recipe a free cook holds as private uses one, book and
  paid-site recipes included. A Premium cook has no limit. A free cook keeps a book, paid-site or web recipe private
  only while a slot is free (ADR-0077 §6, ADR-0089 §5).
- **When a free cook runs out of slots, the import pauses** (ADR-0073 §8). The ordinary slot count already includes
  the cook's private recipes in review, because each holds its slot. When the private items left exceed the free
  slots, it saves no more private items and warns the cook. The cook chooses to stop there, or to make the rest
  public: one list of the remaining recipes with their sources, which the cook may untick, and one confirmation that
  records a separate statement for each recipe. The private copy of a book, paid-site or web item can never go public,
  so for it the choice is skip or stop. The pause is derived from the live count, and the cook's choice is
  stored on the item.
- **A cook who chooses Public for a public web recipe is refused** (ADR-0089 §5). The item is held under
  "Visibility not allowed" until the cook chooses Private or changes the statement. The import never changes the
  choice or edits the recipe to get round the rule.
- **004 FR-028 no longer asks for Premium** on any route (owner ruling, 2026-10-26, ADR-0073 §7). A free cook brings
  in book and paid-site recipes by any route, within their slots.

### 10. When the spend ceiling is reached, matching goes on without the LLM

The owner ruled that there is no per-import cap on LLM calls. ADR-0024's one prod ceiling is the only bound. When it
is reached, this path does not wait for the budget to return.

- **What stops.** For a parse-job line (paste or bulk import), a ceiling denial on the LLM parse leg, on either of its
  in-loop validators, or on the paste-match review is NOT retried. The worker records it and acknowledges the message.
    - The parse leg lands the CRF reading alone. That is ADR-0026's `single-engine` outcome, with the LLM absent. The
      LLM's absence is not written to the parse cache, so the same text is asked again once the budget returns.
    - The review records a `budgetSpent` outcome under its verification key, together with the spend period captured at
      reserve (ADR-0024 §2). Within that period it blocks a resend, the way an exhausted attempt does (ADR-0071 §8). It
      is not a verdict, and it never counts as "a verdict on record that asked identity". So the save path's dedup
      (ADR-0071 §12) still sends a saved line for review.
    - The outcome reads `budgetSpent` only while its period is the current one. In the next period the next matches call
      claims the review and sends it again.
- **What the cook sees.** `matchStateOf` gains the review value `budgetSpent` and the reason `reviewBudgetSpent`. The
  state enum stays closed. A `default` line stays `default`. A line with no proposal stays `noMatch` or `needsChoice`.
  Every other line, curated, remembered and exact-name lines included, reads `needsChoice`, with the proposed food kept
  as a candidate. ADR-0071 §9 records the row.
- **Why every food, and not only the lexical ones.** The owner confirmed that every food goes to the cook, curated
  and remembered matches included. Without the LLM parse leg, nothing reviews the parse itself. A
  curated or exact-name match on a CRF-only phrase can be a confident match to the wrong words.
- **Nothing binds without the cook, in every mode** (owner ruling, second round). With the budget spent, a bulk
  import follows the same process as a single paste, for many recipes. In `keepAsWritten`, `bindBest` and `review`
  alike, a line whose review reads `budgetSpent` is saved as written, with no food and so no nutrition. It is listed
  under "to check" until the cook accepts it, by picking a food or by keeping it as written. A default does not bind,
  and `bindBest` does not bind its top match. The design session drew the "to check" list this way.
- **Scope.** The exception covers the parse-job origin only: paste and bulk import. The save path's verification of a
  saved recipe still treats a ceiling denial as transient. An unreadable counter is still transient and still fails
  closed on every path. The ceiling is enforced in prod only (ADR-0024 §3), so this fallback can only happen in prod.
- **Matching gets worse past the budget, by decision.** The owner accepted that, and said the ceiling itself is
  temporary.

## Consequences

- A bulk import moves only while a client is calling `advance`. Progress lives in the server's rows, so any device the
  cook signs in on can resume it.
- A recipe saved by the import is published and in review until approved (§3). The cook can still open and edit it,
  and `bound_by` follows the food through every later save.
- One read model, three mappings. The paste view, a saved line's badge and the import flag all read the one
  classifier, so the three surfaces cannot disagree about what a verdict means.
- The allowance is one allowance with two channel labels in one table (`paste`, `bulk`). The label says where a unit was
  spent and nothing else (§8).
- With the budget spent, a bulk import keeps working. Its lines are saved as written and wait under "to check" for
  the cook. Nothing waits for the next month.
- The `/api/v1/import` prefix now holds a resource, so a later single-recipe channel under it must be a literal word
  that is not a UUID.

## One-way doors

- **`ingredients.bound_by` and its value set.** Stored on every bound line. Renaming or removing a value means
  rewriting rows.
- **The import's wire contract**, in particular the closed `MatchState` it reuses and the flag states. A new fact is a
  new field or a new reason key.
- **The reason key `reviewBudgetSpent`** on the parse-job view and the import view. Installed clients localize it.
- **The ledger's channel values.** Once 0058 is pushed, `bulk` and `paste` are stored data.

## Residual risks

- **One cook can spend the shared pool.** With no per-import cap, a large bulk import can use the month's ceiling, and
  every cook's paste matching then runs without the LLM until the period ends. The allowance bounds how many recipes a
  day one cook can send, not how much of the pool they use. The rate table, not this ADR, states the pool's cost per
  recipe.
- **A raised ceiling does not revive earlier lines.** A `budgetSpent` outcome reads as spent until its period ends, even
  if the ceiling is raised mid-month. New lines are reviewed again only in the next period.
- **The fallback only fires in prod**, where the ceiling is enforced. It needs a test that injects a denial, because no
  non-prod stage ever produces one.
- **A CRF-only parse is permanent for its job line.** ADR-0026 records the exception: elsewhere a ceiling denial
  retries, so an outage never becomes a fact about a line. The parse cache does not store the LLM's absence, so a
  later job asks again, but the landed job line is not re-parsed.
- **The built modules do not know about the budget yet.** `bindingOf` has no budget input, so it still binds defaults
  and `autoBest` lines. `importFlagOf` flags only a bound line, so it cannot list a line saved as written. The builder
  owes both: a spent budget makes `bindingOf` keep every line without a cook choice as written, and the "to check"
  list covers those lines.
- **A large library takes days.** At 1,000 recipes a rolling day (a paid plan), 017 SC-004's 2,000-recipe export
  finishes on the second day at the earliest. On Free's 200 a day it takes ten days. A paste on the same day uses the
  same allowance.

- **A purge drops open "to check" lines.** That list is derived from the snapshot. When an import is purged, its
  lines that still wait for the cook leave the list and the count. The saved recipe keeps the line as the import left
  it. This follows the owner's ruling literally, and it is open for the owner. To keep those lines findable, the purge
  needs a rule that spares an import with open lines.
- **A free cook out of slots is paused on a book or paid-site item.** The import pauses every private item when no slot
  is free (ADR-0073 §8). A Commise-written public version does not free the private copy from its slot (ADR-0093 §8).
- **One very large import can outlast a purge statement.** The purge deletes 3 imports per statement, and each one
  takes its items and lines with it by cascade. A file of any size is accepted. So one import that holds tens of
  thousands of recipes can make a single statement run past the tick's time. The tick then fails, and the next tick
  tries the same import again.

## Follow-ups

- Rename the module folder `src/migrations/` to `src/import/`, so it follows the route. It also sits beside
  `src/database/migrations/`, where "migrations" means schema migrations.
- Edit migration 0058 in place: channel `bulk` for bulk import, and change the comments that say a migration file is
  one unit. Count every channel against the one allowance, and exempt test principals (ADR-0093).
- Add the `budgetSpent` review value and its worker outcome, the `reviewBudgetSpent` reason, and the CRF-only landing
  on a ceiling denial. Each needs a test that fails on a return of the old transient behaviour.
- Set the provenance label from the per-recipe statement (§9), and store the statement and citation with the
  recipe.
- Give `bindingOf` a budget input and build the "to check" list (§10).
- Build the out-of-slots pause and take the slot lock on each private save, so a private recipe holds its slot from
  the save (§9, ADR-0073 §5 and §8).

## Related work

- **URL import.** A link import fetches the page on the cook's device first and on the server if that fails (spec
  004, ADR-0093 §2, owner ruling 2026-11-15). Detection on a paste never fetches. Every import goes through one
  pipeline with source detection first.

## Alternatives

- **`/api/v1/recipes/migrations`.** Spec 017's proposed name. The owner chose `/api/v1/import`.
- **`/api/v1/imports`.** ADR-0071's follow-up named the plural. The owner chose the singular.
- **Background matching or binding.** The worker holds no caller credential, and food search as a service identity is
  refused (ADR-0071 §1).
- **A stored `flagged` column.** It goes wrong the moment a verdict lands. The flag is derived (§6).
- **Food names on the import's rows.** ADR-0045 keeps names out of the recipe database.
- **A server bind recorded as a resolution correction.** A bind the cook did not make is not a correction. Recording
  it teaches the memo tier from guesses.
- **A version counter bumped by recipe-service writes.** Verdicts land from the worker by key, so the arrival of a
  verdict does not move a counter. `version` is a digest of what the view was built from, verdicts included, computed at
  read time and never stored.
- **Server-sent events or a WebSocket.** Every browser-facing service is bearer-only (ADR-0047). The import view is
  polled, like the parse job.
- **Keeping the import's state in the device draft.** The draft's format is a one-way door (ADR-0057), and the import
  must resume on another device.
- **A new verification-message origin.** The import's lines are parse-job lines, so they reuse the parse-job origin
  and its call site.
- **Parsing the export archive on the server.** The client reads the file and sends recipes. An archive is hostile
  input that the server then has to unpack, and the user bringing the bytes is the safer channel (016, finding 3).
- **Rebinding a cook's pick on a late verdict.** A late verdict never replaces the cook (ADR-0071 §9).
- **A response maximum on candidates.** The wire has no upper bound, so the server can change its own limit.
- **A per-import cap on LLM calls.** The owner ruled it out. The prod ceiling is the one bound.
- **Retrying a ceiling denial on this path.** It holds a cook's paste or import until the next month. The owner
  ruled that matching goes on without the LLM instead (§10).
