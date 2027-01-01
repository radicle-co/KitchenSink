# 0102: A public version of an imported recipe is stored as Commise-written text, with its own provenance, credit, source record and fingerprint

- **Status:** Accepted
- **Date:** 2026-11-27
- **Amended by:** [ADR-0112](0112-fingerprint-format-1-defines-its-own-words.md): decision 6, the words of format 1 and
  the normalised title. [ADR-0115](0115-fingerprint-format-1-defines-its-runs-hash-and-key.md): decision 6, the runs,
  the hash and the key. Every other part stands.
- **Amends:** [ADR-0093](0093-imported-recipes-go-public-only-as-a-commise-written-version.md) §4, the bullet "The
  writer sees the recipe's facts only, never the source's wording" (decision 1). ADR-0093 §5, the bullet that makes a
  site paid when "Its domain is on the paid list" (decision 2). The same paid-list rule is stated in `016-FR-080` and
  `004-FR-014`, and this decision applies to them too.
  [ADR-0024](0024-llm-spend-ceiling-reserve-then-settle.md) §3: a third path that does not retry a ceiling denial
  (decision 9).
- **Relates to:** [ADR-0101](0101-a-paste-spends-its-import-unit-when-it-is-saved.md): when a paste pays.
  [ADR-0089](0089-a-pasted-web-link-sets-the-source-and-a-web-copy-stays-private.md) §6 and
  [ADR-0095](0095-a-recorded-source-is-kept-and-a-recipe-is-public-only-with-a-statement.md): the evidence record and
  the statement record this feature extends. [ADR-0074](0074-content-source-check.md): the hold every public door
  passes. [ADR-0073](0073-free-tier-private-slots.md): slots. [ADR-0072](0072-bulk-recipe-import.md): the import
  route and its 30-day purge. [ADR-0035](0035-schema-stacks-decoupled-from-service-deploys.md): expand-only
  migrations. [ADR-0062](0062-stage-scoped-metrics-and-alarm-relay.md): metrics carry `Stage`.
  [ADR-0109](0109-a-recipe-from-another-person-is-public-with-an-open-grant.md): a recipe from another person can be public with an open grant, through a separate path.
  [ADR-0103](0103-the-recipe-state-model-is-code-and-staff-can-clear-the-correction-hold.md): the state model, `refusalOf`
  and each hold as its own stored fact. [ADR-0104](0104-a-recipe-stores-its-origin-in-one-column.md): `origin`, and
  `commiseWritten` written only by this publish. [ADR-0105](0105-a-held-recipe-is-hidden-never-made-private.md): a hold
  hides and never makes private, and the save sheet. [ADR-0106](0106-a-correction-hold-has-two-ways-back-each-one-audited-record.md):
  the terms of `recipe_held_from_readers`.
- **Drivers:** spec [003B](../../../specs/003B-public-rewrite/spec.md), its
  [data model](../../../specs/003B-public-rewrite/data-model.md) and its
  [research](../../../specs/003B-public-rewrite/research.md). Owner rulings: 2026-11-15 (the licence and its credit
  "Commise and contributors", one public version per page, no caps), 2026-11-17 (the writer reads the facts sheet and
  the source step text, the credit wording, and no unit for a public version), 2026-11-19 (who holds the attempt count), 2026-12-07 (making a public version private spends a free cook's slot, and a too-close
  edit may be saved and hidden).
  Some decisions rest on spec defaults that carry no owner ruling: decision 4's label on C-11, decision 6 on C-14
  (the source record is kept) and C-26 (key custody), decisions 7 and 9 on C-25 (the job window), and decision 8 on
  C-15 (the spend).

## Context

ADR-0093 made a Commise-written version the only public form of an imported recipe, and left the build to spec 003B.
The spec settles how that version is written, checked, stored and shown. Several of its choices are stored values and
columns that cannot change once rows exist, and two of them change sentences in ADR-0093. The data model says every
one-way door goes in an ADR before code. This is that ADR. The data model stays the authority for each column's full
rule. This ADR names the doors and the decisions behind them.

## Decision

### 1. The writer reads the facts sheet and the source step text

The writer (spec 027's step-writing engine) reads the facts sheet and the source's step text (`027-FR-035`), with
the output language (`003B-FR-030b`), and nothing else: never the page address, the cook's statement, the source
title or a headnote. Reuse of the source's wording is caught by the fingerprint check (decision 6), and the
two-way fact check and the cook's review still run. No Anthropic model writes a public version. The writer never
fetches a page.

### 2. A paid-list domain alone is not a clear paid signal

A source is paid only when a clear signal is read: `isAccessibleForFree` false, or a metered paywall. A domain on the
paid list of `004-FR-014` is a known paid site, but the list alone is not a clear signal. A page on that list with no
clear signal, and a signal that cannot be read, take the rewrite path to public with the paid credit (no site named)
and no paid hold, and the source is classified `thirdParty`. The source record keeps the list fact for monitoring.

### 3. A public version is `origin = 'commiseWritten'`

- Publish writes `recipes.origin = 'commiseWritten'` (ADR-0104 D5). ADR-0104's expand change adds the value. This
  feature adds no value to any CHECK and no value of the old triple. Publish passes no provenance to `create`, so it
  writes no `recipe_source_evidence` row. It writes `content_pasted_at` NULL and `cloned_from_id` NULL, and its only
  attestation is the `publicConfirm` row of decision 4.
- `recipes.source_record_id` (uuid, foreign key to `recipe_source_records`, no cascade) says the text derives from a
  source record. It is set on a public version and on a cook's copy of one.
- `recipes.source_page_key` (text) holds the page key on a public version only. A partial
  `UNIQUE (source_page_key) WHERE source_page_key IS NOT NULL AND deleted_at IS NULL` gives one public version per page
  and is Publish's idempotency key. The key is held until the version is deleted. A delete in the app (`deleted_at`)
  frees it at once, although the row stays. No hide, review outcome or audience change releases it: an overturned
  decision would otherwise collide on the unique index.
- These CHECKs hold the shape, under these names:
    - `recipes_public_version_has_record`: `origin <> 'commiseWritten' OR source_record_id IS NOT NULL`;
    - `recipes_public_version_has_page_key`: `origin <> 'commiseWritten' OR source_page_key IS NOT NULL`;
    - `recipes_page_key_only_public_version`: `source_page_key IS NULL OR origin = 'commiseWritten'`;
    - `recipes_record_origins`: `source_record_id IS NULL OR origin IN ('commiseWritten', 'unstated')`, so a recipe with
      a record cannot be declared the cook's own;
    - `recipes_commise_written_not_clone`: `origin <> 'commiseWritten' OR cloned_from_id IS NULL`, so the database
      itself enforces "written only by the publish".
- A cook's copy of a public version (`CLONE_OF_PUBLIC_VERSION`) has origin `unstated`. It keeps `source_record_id`
  and `public_credit`, has no page key, and is created as a private draft that uses no slot (ADR-0073 §12). Its source
  is locked (`sourceLockOf` answers locked when `source_record_id` is set). `refusalOf` answers
  `REFUSAL_PUBLIC_VERSION_COPY` first, from the fact `source_record_id IS NOT NULL AND origin <> 'commiseWritten'`,
  and never from `cloned_from_id`, which erasure clears. A publish of the copy saves the draft and refuses (ADR-0105
  D6). The reason ships as `details.reason: 'REFUSAL_PUBLIC_VERSION_COPY'` from the start. It has never shipped, so it
  needs no dual-accept window (ADR-0103 D4).

### 4. The label and the licence are derived, never stored

The rights label "Written by Commise" (`ORIGIN_COMMISE_WRITTEN`, always with the AI line) is derived in recipe-core
from `origin` alone. The licence `cc-by-sa-4.0`, credited "Commise and contributors", is derived from
`source_record_id IS NOT NULL` (`licenceOf`), so a cook's copy keeps the licence and does not take the label. There is
no column for either. No rewritten-fact edge applies to a recipe with `source_record_id` set, so neither carries
"Adapted by you". The label is open to the web (`021-FR-002`). It is never "Written by you" or "Adapted by you".
Publish is the cook's acceptance of the licence for their later edits. It is recorded as one
`recipe_statement_attestations` row: mode `implicit`, choice `publicConfirm`, action `create`, wording
`publicVersionConfirm.v1`.

### 5. The credit is stored on the recipe

`recipes.public_credit` (text, `free` or `paid`) is set in the Publish transaction from the credit the cook was shown,
with two CHECKs: the value (`recipes_public_credit_value`), and
`(public_credit IS NOT NULL) = (source_record_id IS NOT NULL)` (`recipes_public_credit_iff_record`). Display reads this
column. `free` names and links the site's registrable domain, read through the source record. `paid` names no site and
its structured data carries no `isBasedOn`. A copy inherits the value at clone.

### 6. The source record and the wording fingerprint

- **`recipe_source_records`** is one row per third-party import item, written in the transaction of the item's save or
  the job's creation. It is append-only for every role by trigger, holds no cook id, and is not cascaded from any
  recipe, so it outlives the private copy and the public version. The account erasure deletes no row here, and the
  reason stands in the table's comment. The one exception to append-only is the removal of a cook's own site address
  (`016-FR-037`), which the account-closure worker brings with its own change to the trigger. How long a record is
  kept (C-14) is decided before the first one is written. It holds the classification and its inputs, the page key,
  the registrable domain, the page's publication date and language, and the fingerprint. It never holds source text. A
  paste with no page address writes no record and is Private only.
- **Paired keys.** `recipe_source_records` is unique on `(id, page_key)`, and each copy of a page key points at that
  pair, so a row cannot name a record with another page's key.
- **Fingerprint format 1.** The comparison form is 027 research R3's. The record stores keyed hashes of each word 5-shingle of the source steps and each word
  2-shingle of the source title, and one hash of the normalised title. Each hash is the first 8 bytes of an
  HMAC-SHA-256, stored as a signed `bigint`. `fingerprint_format` and `fingerprint_key_version` are stored with them.
  A later format keeps the reader of every earlier one, because no text is kept to recompute from.
- **Key custody.** The key is one AWS Secrets Manager secret owned by this feature. It holds every key version.
  Rotation adds a version and never deletes one. A check uses the stored key version's key. A missing key version is an
  operator fault: a later write that leaves the recipe public answers a retryable `503 { code: 'checkUnavailable' }`
  and raises an alarm, and Publish answers the same `503` and leaves the job `ready`, with no attempt spent.
- The wording check runs inside every write that leaves a public version published and public, when its steps or
  title changed or the write is the move into published and public (an edit, a version restore, `setVisibility`, a
  draft's publish). One pure function, `wordingCheckDue`, decides.
- An editor write that the check refuses answers ADR-0105 D5: `400 INVALID_VISIBILITY`,
  `details.reason: 'REFUSAL_SAVE_CANNOT_STAY_PUBLIC'`, `details.cause: 'tooClose'`, with the ADR-0105 D5 sheet.
  `422 tooSimilar` is the job Publish's answer only. Making the version private spends a slot for a free cook
  (ADR-0073). With no free slot, `heldSave: 'hide'` saves the edit and sets the wording hold.
- **The wording hold** (`HOLD_WORDING_TOO_CLOSE`) is one stored fact: `recipes.wording_hold boolean NOT NULL DEFAULT
false`, with CHECK `recipes_wording_hold_public_version` (`NOT wording_hold OR origin = 'commiseWritten'`). It is set
  only by an editor write that the check refuses, with `heldSave: 'hide'` and no free slot. A write on which the check
  runs and passes clears it, in the same UPDATE. No visibility write touches it, and a `503 checkUnavailable` writes
  nothing. 003B builds no staff clear. Spec 020's `referralCleared` decision adds one later.
  `recipe_held_from_readers` gains one line, `OR coalesce(r.wording_hold, false)`, and keeps its signature and key
  format. `hiddenReasonOf` answers `tooClose`. A clone never copies the hold, it writes no `recipe_source_hold_clears`
  row, and a hidden version uses no slot (ADR-0105 D2).

### 7. The writer job keeps the source steps only while it can still use them

- **`public_version_jobs.path`** is `public`, `both` or `later`. It is stored at Start, never changed, and never
  inferred from `private_recipe_id` or the item key.
- **The attempt count has one holder, chosen by `path`.** The job has no `attempts` column.
  `recipe_import_items.public_attempts` holds it for `public`, and `recipes.public_attempts` holds it for `both` and
  `later` (each `smallint`, 0 to 3). Saving an item into a private recipe copies the count across. Edits never reset
  it.
- **`public_version_jobs.source_steps`** (jsonb, `{ text }[]`) holds the source step text the writer reads, beside
  `facts_snapshot`. It is never returned by a read and never logged. The job's text (`source_steps`, `facts_snapshot`,
  `output`) is cleared in the update that moves the job into a final state or cancels it. A job sweep on the
  band-drain tick ends every expired job, so while the sweep runs the job's text is gone at most 73 h 15 min after
  Start (FR-033's bound, derived in the data model). The item's own draft, `recipe_import_items.payload`, is not
  touched by the job or the sweep. Only the save clears it. An explicit discard deletes it with the import. Otherwise
  ADR-0072's 30-day purge removes it.
- **The AI-use counters** `public_writer_calls` (integer) and `public_writer_cost_micro_usd` (bigint) are held by
  the import item when the job has one, and by the job when it has none. Calls add one on each claim. Cost is added at
  the spend settle. They feed the AI-use metric (spec 003B FR-086), which carries `Stage`.
- Finished jobs are deleted 7 days after `finished_at`. The table is user-keyed and is covered by erasure and by the
  test-principal purge.

### 8. Spend is operating cost under its own call site

The writer reserves and settles against the one ADR-0024 pool under the call site `import-public-rewrite`, under the
one verification role. It is operating cost, never a cook's AI use, and it spends no import unit (ADR-0101). One
public version per page and three attempts per holder bound it under the pool's ceiling. There is no daily cap.

### 9. A ceiling denial ends the job, and is never retried

This is ADR-0024 §3's third path that does not retry a ceiling denial, beside the parse-job line and the content
source check. A denial ends the job `budgetSpent` at once, refunds the reservation, and acknowledges the message, so
it is never redelivered. An unreadable counter and a transport failure still retry: the message is not acknowledged
and the worker re-claims the job without spending an attempt.

## Consequences

- A public version's facts come from the source, and its words come from Commise. Nothing stored keeps the source's
  text after the job ends, so the wording check reads hashes only.
- Each public version points to one source record, and one record has at most one live public version.
- A fingerprint key version can never be removed. Losing one makes every recipe checked with it fail closed to
  `checkUnavailable` until the key is restored.
- A cook's copy of a public version cannot go public. Making it public as the cook's own adaptation is parked with
  `021-FR-005`.
- A hidden public version keeps its page key, so it blocks other cooks from that page until it is deleted. Releasing the key without a delete needs a migration that changes `recipes_public_version_has_page_key`.
- A rollback of either binary keeps the fifth term in force, so held readers stay hidden. It fails closed. The term is
  forward-only. A service rolled back past 003B runs no wording check, so it can leave a too-close edit readable on an
  unheld version. This is write-side and accepted. The same rollback lets the cook state a source on a copy, and
  `recipes_record_origins` refuses it with `23514`.
- The writer is the first operating-cost consumer that a cook's choice starts. It competes with parse and match for
  the one pool.

## One-way doors

- `origin = 'commiseWritten'` as written by Publish, the copy's origin `unstated`, `recipes.source_record_id`,
  `recipes.source_page_key` with its partial unique index and that index's condition, the named CHECKs of decision 3,
  and `recipes.engine_version`.
- `recipes.wording_hold`, its CHECK, the fifth term of `recipe_held_from_readers`, and the owner-only wire value
  `hiddenReason: 'tooClose'`.
- The derived label "Written by Commise" and the licence `cc-by-sa-4.0`, which installed clients localize and
  published pages carry.
- The wire values `REFUSAL_PUBLIC_VERSION_COPY` and `cause: 'tooClose'` on `INVALID_VISIBILITY`, and `422 tooSimilar`
  on Publish only.
- `recipes.public_credit` and its value set.
- `recipe_source_records`, its append-only trigger, and fingerprint format 1 with its stored key versions.
- The paired keys: UNIQUE `(id, page_key)` on `recipe_source_records`, and the keys on that pair from
  `public_version_jobs` and from `recipes`.
- `public_version_jobs.refusal` and its four values (`factMissing`, `factAdded`, `tooSimilar`, `unreadable`).
- `public_version_jobs.path` and its value set, the two `public_attempts` columns, `source_steps`, and the two
  AI-use counters on the item and the job.
- The call site name `import-public-rewrite` in the spend registry.
- The wording key `publicVersionConfirm.v1` in the closed list of Public confirmations.
- The job `state` values, which reach the wire as `publicVersionJob.state`, and the `engine_version` format
  `{modelId}#{promptSha256}`, which is copied onto the public version.
- The routes and refusal codes of the public-version API. Their authority is
  [`contracts/publicVersion.api.md`](../../../specs/003B-public-rewrite/contracts/publicVersion.api.md).
- The `source_class`, `classification` and `language` value sets of `recipe_source_records`.
- `recipe_import_items.evidence`, `statement_wording_version` and `statement_wording_locale`. A new key of `evidence` is
  read one release before it is written. The paste switch opens only when no task runs that is older than the save's
  evidence step, because an older task leaves the first page's facts beside a replaced recipe and its save is refused by
  the CHECK. No rollback goes below that release while pastes are held.

## Alternatives

- **A writer that reads the facts only (ADR-0093 §4 as written).** Replaced by the owner ruling of 2026-11-17
  (`027-FR-035`). The fingerprint check is what catches reuse of the source's wording.
- **Store the label and licence as columns.** Rejected: both follow from `origin` and `source_record_id`, and a second
  store can disagree with them.
- **The copy takes `commiseWritten`.** Rejected: it breaks ADR-0104 D5 and labels the cook's edits "Written by
  Commise". A ninth origin value was also rejected, because it supersedes ADR-0104 D1.
- **Release the page key on a hide or a rejection.** Rejected: an overturned appeal would collide on the unique index.
- **A timestamp or an enum for the wording hold, or a database ratchet on its clear.** Rejected: it is one fact, and
  the database cannot tell a staff clear from a cook's own passing write.
- **Keep the source text to compare later edits against.** Rejected: a hash set answers the same closeness measures
  with no text kept.
- **Infer the job's path from `private_recipe_id`.** Rejected: that column goes to NULL when the copy is deleted, and
  the path then reads as `public`.
- **Retry a ceiling denial for the writer.** Rejected: it holds the cook's import until the next month while they wait
  on the screen.
