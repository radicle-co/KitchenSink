# Data Model — Legal Compliance Framework

**Feature**: [016](./spec.md) · **Plan**: [plan.md](./plan.md) · **Research**: [research.md](./research.md)

All nine tables live in the existing `kitchensink_identity` database and are declared **once**, in
`packages/services/identity/src/database/schema/legal.ts` (`GR-021`: one declarer per table name). No name
below collides with a shipped table. Timestamps are `timestamptz`; identifiers are ULIDs as `text`
(`GR-019`: no sentinels — an id is required except on create, where it is generated).

_(amended 2026-11-03, owner ruling, ADR-0082)_ Sections 10 to 15 are new. Section 14 is a tenth identity table.
Sections 10 to 13 and 15 are **owned by recipe-service or the service that fetches**, not identity. They are specified
here because 016 owns the rule each one records. `staff-architect` confirms the placement and the shapes at PLANNING
and BLUEPRINT. The product is not live and holds no user data, so no backfill is owed. Every change to a shipped
table is still expand-first.

**Legal documents are not modelled here.** Per [R3](./research.md#r3), they are versioned in-repo content
with a manifest; only the _version identifier_ reaches the database.

---

## 1. `terms_acceptances` — the licence's evidentiary record

The most important table in the feature: it is what makes `FR-010`'s licence real.

| Column        | Type                   | Notes                                                      |
| ------------- | ---------------------- | ---------------------------------------------------------- |
| `id`          | `text` PK              | ULID                                                       |
| `account_id`  | `text` NOT NULL        | FK → accounts                                              |
| `document_id` | `text` NOT NULL        | Closed union: `terms`, `privacy`, `community`, `infringer` |
| `version`     | `text` NOT NULL        | Matches a version in the in-repo manifest                  |
| `locale`      | `text` NOT NULL        | The locale the user was **shown** (`FR-002`)               |
| `accepted_at` | `timestamptz` NOT NULL |                                                            |

**Append-only. Superseded rows are never updated or deleted** (`FR-002`, `FR-052`) — an acceptance record is
evidence, and evidence that can be rewritten is not evidence. Enforced by the DAL exposing no update or delete
path, and asserted by an integration test that attempts both.

Index: `(account_id, document_id, accepted_at DESC)` — the current-acceptance lookup runs on every
content-creating request.

**Derived, never stored**: whether an account is current on terms. `acceptancePolicy.ts` computes it from the
latest row per document versus the manifest's current version. Storing it would create a second source of
truth that drifts the moment a document is published.

---

## 2. `consents` — one row per (account, purpose)

| Column         | Type                   | Notes                                                                          |
| -------------- | ---------------------- | ------------------------------------------------------------------------------ |
| `id`           | `text` PK              | ULID                                                                           |
| `account_id`   | `text` NOT NULL        |                                                                                |
| `purpose`      | `text` NOT NULL        | **Closed union**, shared via `@kitchensink/schema-identity`                    |
| `lawful_basis` | `text` NOT NULL        | Closed union: `consent`, `contract`, `legitimate_interest`, `legal_obligation` |
| `granted_at`   | `timestamptz` NOT NULL |                                                                                |
| `withdrawn_at` | `timestamptz` NULL     | Non-null = withdrawn; the row is never deleted                                 |

Unique: `(account_id, purpose)` where `withdrawn_at IS NULL` — at most one live consent per purpose.

**Purposes at v1**: `special_category_dietary`, `special_category_health`, `special_category_religious`,
`marketing_email`, `product_analytics`. `FR-036` requires special-category processing to carry an explicit
basis and forbids inferring it from ordinary account use — so the three special-category purposes may only
ever hold `lawful_basis = 'consent'`, enforced in `consentPolicy.ts` and asserted by a unit test that would
fail if the constraint were relaxed.

Withdrawal never deletes: `FR-035` and a regulator both need to know _when_ consent ended.

---

## 3. `age_assurances` — the basis, not the birth date

| Column            | Type                   | Notes                                                                  |
| ----------------- | ---------------------- | ---------------------------------------------------------------------- |
| `user_id`         | `text` PK              | One per account; references `users (id)` and is deleted with it        |
| `basis`           | `text` NOT NULL        | Closed union: `self_attested`, `payment_verified`, `operator_reviewed` |
| `floor_met`       | `integer` NOT NULL     | The floor applied, 13 to 16, recorded because it varies by market      |
| `asserted_at`     | `timestamptz` NOT NULL | The database's clock                                                   |
| `wording_version` | `text` NULL            | The wording the cook saw, e.g. `ageConfirm.v1` (003B FR-016)           |
| `locale`          | `text` NULL            | The language of that wording, 2 to 35 characters                       |

A `self_attested` row always has `wording_version` and `locale`. A cook with a lower floor on record who later confirms 16 is raised to 16, and a stronger basis replaces a weaker one; the change that first writes a lower floor or another basis builds that.

Per [R4](./research.md#r4) **no date of birth is stored.** `FR-008` asks for a recorded basis; a birth date
would be personal data with no other use in this product.

---

## 4. `notices` — a report about specific content

| Column                      | Type                   | Notes                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                           |
| --------------------------- | ---------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `id`                        | `text` PK              | ULID                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                            |
| `reference`                 | `text` UNIQUE NOT NULL | The human-quotable acknowledgement reference (`FR-016`)                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                         |
| `reporter_name`             | `text` NOT NULL        |                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                 |
| `reporter_email`            | `text` NOT NULL        | The only contact channel; no account required                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                   |
| `content_type`              | `text` NULL            | Closed union: `recipe`, `creator_profile`, `lesson` — opaque by design ([R2](./research.md#r2)). NULL only for an `author_request` that gave a receipt code and no target. If the code does not match, staff judge the request on its evidence (spec `FR-016`).                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                 |
| `content_id`                | `text` NULL            | Opaque; **no FK** — the target lives in another service. For a recipe it is the recipe's row id, resolved at submission from the public id through recipe-service's internal lookup (`003A` publicAddressAndAppLinks.md, internal lookups). The public id is never stored, so a renewal (`FR-037`) cannot strand a notice. A retired id resolves to nothing. For every ground the notice then stores NULL here, keeps `content_type`, and is judged on its evidence. So NULL means an `author_request` that gave a receipt code and no target, or any notice whose target was a retired id. An `author_request` with a code and no current target runs the code-only scan. If the code does not match, staff judge it on its evidence. An `author_request` with a retired target and no code finds nothing, and staff judge it on its evidence (spec `FR-016`). |
| `grounds`                   | `text` NOT NULL        | Closed union: `copyright`, `trademark`, `privacy`, `illegal_content`, `terms_violation`, `author_request`, `other`                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                              |
| `author_proof`              | `text` NULL            | Closed union: `receipt`, `account_check`. Non-null only for `author_request`, once the proof passed. The code is never stored                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                   |
| `statement`                 | `text` NOT NULL        | The reporter's own words                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                        |
| `state`                     | `text` NOT NULL        | See the state machine below                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                     |
| `declined_reason`           | `text` NULL            | Non-null only in `declined` — `FR-024` requires a recorded reason, never a silent drop                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                          |
| `submitted_at`              | `timestamptz` NOT NULL |                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                 |
| `decision_due_at`           | `timestamptz` NOT NULL | Derived at acknowledgement from grounds: 24h for `copyright`/`illegal_content`, 7d otherwise (`FR-017a`). **Stored, not recomputed** — `FR-017b` runs the clock from acknowledgement, so reclassification can shorten it without the original ever being lost                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                   |
| `reporter_pseudonymised_at` | `timestamptz` NULL     | Set by the sweep once the counter-notice window closes (`FR-052b`); `reporter_name` and `reporter_email` are blanked at the same moment                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                         |

Index: `(state, submitted_at)` for the triage queue; `(content_type, content_id)` to find every notice against
an item, which `SC-004`'s single-record compliance history needs.

### Notice state machine (`noticeStateMachine.ts`, pure)

```text
received ──▶ under_review ──┬──▶ actioned ──┬──▶ counter_noticed ──┬──▶ restored
                            │               │                      └──▶ upheld
                            │               └──▶ (terminal)
                            ├──▶ no_action  (assessed, nothing to do — still recorded)
                            └──▶ declined   (not processed; reason REQUIRED)
```

Every transition is total and testable without a database. **`received` is reachable from nothing and
`declined` requires a reason** — the two properties that make silence impossible, which is the failure mode
`FR-017` and `FR-024` exist to prevent.

---

For `author_request`, the reporter's name and email and the recipe ids the proof resolved are working data on the notice while the request is open. Staff use them to check identity and send the decision. When the decision is delivered, they move to the sealed store (spec `FR-052a`) and the working copy is deleted, on the same timing as `FR-052b`. Test scenario: after the decision email is sent, the working contact record is gone and a sealed record exists. The sealed store's schema is owed to the 016 plan.

## 5. `notice_decisions` — what we did, and why

| Column                    | Type                         | Notes                                                                                                                                                          |
| ------------------------- | ---------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `id`                      | `text` PK                    |                                                                                                                                                                |
| `notice_id`               | `text` NOT NULL              | FK → notices                                                                                                                                                   |
| `action`                  | `text` NOT NULL              | Closed union: `removed`, `disabled`, `demoted`, `restricted`, `no_action`                                                                                      |
| `ground`                  | `text` NOT NULL              | The provision or terms clause relied on (`FR-018`)                                                                                                             |
| `facts`                   | `text` NOT NULL              | The facts relied on                                                                                                                                            |
| `automated_means`         | `boolean` NOT NULL           | `FR-018` requires disclosing this. Expected `false` at launch — adjudication is human                                                                          |
| `decided_by`              | `text` NOT NULL              | Operator identity                                                                                                                                              |
| `decided_at`              | `timestamptz` NOT NULL       |                                                                                                                                                                |
| `statement_in_app_at`     | `timestamptz` NULL           | In-app surfacing (`FR-018a`)                                                                                                                                   |
| `statement_email_at`      | `timestamptz` NULL           | Email **accepted by the provider**. This is the field that discharges the obligation — an in-app-only statement reaches nobody who has stopped opening the app |
| `email_attempts`          | `integer` NOT NULL DEFAULT 0 | Retry count (`FR-018b`)                                                                                                                                        |
| `email_last_error`        | `text` NULL                  | Last failure, so the alert can say what went wrong                                                                                                             |
| `derived_copies_actioned` | `boolean` NOT NULL           | `FR-022`: removing only the original is **not** compliance. Not applicable for `author_request` (spec `FR-022`).                                               |

The statement of reasons is **derived** from this row, not stored separately — one authoritative
representation, and delivery is recorded on the decision it communicates.

---

## 6. `counter_notices`

| Column                      | Type                   | Notes                                                                                                                                                                                                                                                         |
| --------------------------- | ---------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `id`                        | `text` PK              |                                                                                                                                                                                                                                                               |
| `notice_id`                 | `text` NOT NULL        | FK → notices                                                                                                                                                                                                                                                  |
| `account_id`                | `text` NOT NULL        | The uploader; authenticated (`FR-019`)                                                                                                                                                                                                                        |
| `statement`                 | `text` NOT NULL        |                                                                                                                                                                                                                                                               |
| `submitted_at`              | `timestamptz` NOT NULL |                                                                                                                                                                                                                                                               |
| `decision_due_at`           | `timestamptz` NOT NULL | Derived at acknowledgement from grounds: 24h for `copyright`/`illegal_content`, 7d otherwise (`FR-017a`). **Stored, not recomputed** — `FR-017b` runs the clock from acknowledgement, so reclassification can shorten it without the original ever being lost |
| `reporter_pseudonymised_at` | `timestamptz` NULL     | Set by the sweep once the counter-notice window closes (`FR-052b`); `reporter_name` and `reporter_email` are blanked at the same moment                                                                                                                       |
| `restoration_decision`      | `text` NULL            | Closed union: `restored`, `upheld`                                                                                                                                                                                                                            |
| `restoration_decided_at`    | `timestamptz` NULL     |                                                                                                                                                                                                                                                               |

---

## 7. `infringement_strikes` — the repeat-infringer tally

| Column        | Type                   | Notes                                          |
| ------------- | ---------------------- | ---------------------------------------------- |
| `id`          | `text` PK              |                                                |
| `account_id`  | `text` NOT NULL        |                                                |
| `notice_id`   | `text` NOT NULL        |                                                |
| `decision_id` | `text` NOT NULL        |                                                |
| `accrued_at`  | `timestamptz` NOT NULL |                                                |
| `reversed_at` | `timestamptz` NULL     | Set when a counter-notice restores the content |

`repeatInfringerPolicy.ts` (pure) takes the live strikes and returns terminate / do-not-terminate. `FR-020`
requires **one** threshold applied to every account without exception, so the threshold is a single constant
consumed by that one function — never a per-caller literal.

**This table is also `015`'s hook**: `FR-023` requires an actioned notice to reverse the reward grant the
publication earned, so a decision that accrues a strike also emits the reversal.

---

## 8. `data_export_requests`

| Column         | Type                   | Notes                                                                               |
| -------------- | ---------------------- | ----------------------------------------------------------------------------------- |
| `id`           | `text` PK              |                                                                                     |
| `account_id`   | `text` NOT NULL        |                                                                                     |
| `state`        | `text` NOT NULL        | Closed union: `queued`, `building`, `ready`, `delivered`, `failed`                  |
| `requested_at` | `timestamptz` NOT NULL |                                                                                     |
| `deadline_at`  | `timestamptz` NOT NULL | `requested_at` + 1 month, stored so the promise is auditable rather than recomputed |
| `completed_at` | `timestamptz` NULL     |                                                                                     |
| `artifact_key` | `text` NULL            | S3 key; the link handed to the user is time-limited and derived, never stored       |

---

## 9. `legal_holds` — why a record outlived its period

| Column        | Type                   | Notes                                                                                                                    |
| ------------- | ---------------------- | ------------------------------------------------------------------------------------------------------------------------ |
| `id`          | `text` PK              |                                                                                                                          |
| `record_type` | `text` NOT NULL        | Closed union: `notice`, `decision`, `counter_notice`, `strike`, `acceptance`, `restriction_statement` (added 2026-11-03) |
| `record_id`   | `text` NOT NULL        |                                                                                                                          |
| `reason`      | `text` NOT NULL        | Substantive; a one-word reason is a defect                                                                               |
| `placed_by`   | `text` NOT NULL        | A named human, not a service                                                                                             |
| `placed_at`   | `timestamptz` NOT NULL |                                                                                                                          |
| `lifted_at`   | `timestamptz` NULL     | Null = still held                                                                                                        |

⛔ **A hold is a row, never a boolean on the held record.** A flag records _that_ something was kept; this
records _why_, _by whom_, and _whether it still applies_ — the only version that answers the question a
regulator actually asks. `FR-052c`.

---

## 10. The public-domain record (recipe-service, `FR-015k`) _(added 2026-11-03, ADR-0082)_

The record lives on ADR-0023's curator grant, as amended by ADR-0082. There is **no new `sourceType` value**. Label 7
is derived from the grant plus a passing record, by the rights-label Policy (`spec FR-015d`), and is never stored.

`public_domain_records`, one row per book or edition used:

| Column                  | Type                   | Notes                                                                        |
| ----------------------- | ---------------------- | ---------------------------------------------------------------------------- |
| `id`                    | `uuid` PK              |                                                                              |
| `title`                 | `text` NOT NULL        | The work's title                                                             |
| `first_published_year`  | `integer` NOT NULL     | The FIRST publication, never a manuscript date                               |
| `first_published_place` | `text` NOT NULL        | Country or city                                                              |
| `no_named_author`       | `boolean` NOT NULL     | True for an anonymous, corporate or test-kitchen book. Then test 1 is enough |
| `edition_used`          | `text` NOT NULL        | The old edition the text was taken from                                      |
| `markets_checked`       | `text[]` NOT NULL      | Closed union of market codes                                                 |
| `checked_by`            | `text` NOT NULL        | A named curator account                                                      |
| `checked_at`            | `timestamptz` NOT NULL |                                                                              |
| `rule_version`          | `text` NOT NULL        | The version of the `FR-015k` rule table it was judged under                  |

`public_domain_creators`, one row per named creator of a record:

| Column                | Type               | Notes                                               |
| --------------------- | ------------------ | --------------------------------------------------- |
| `record_id`           | `uuid` NOT NULL FK |                                                     |
| `name`                | `text` NOT NULL    |                                                     |
| `role`                | `text` NOT NULL    | Closed union: `author`, `translator`, `illustrator` |
| `death_year`          | `integer` NULL     | NULL means not known, and a NULL fails test 2       |
| `mort_pour_la_france` | `boolean` NOT NULL | The French CPI L123-10 check. True fails test 3     |

- A record with `no_named_author` has no creator row, and a record without it has at least one. A deferred
  constraint trigger enforces both halves, because a CHECK cannot see another table's rows.
- "Passes" is **derived at read time** by one pure function, `publicDomainGate(record, creators, today)`. The rule
  rolls forward each 1 January, so a stored pass goes stale. A record that fails today can pass in a later year.
- A recipe under the curator grant references its record by `public_domain_record_id`. A recipe with the reference
  and a failing record is label 3 or 4 by its source, never label 7.

## 11. The recipe licence choice (recipe-service, `FR-010`, `FR-033`) _(added 2026-11-03, ADR-0082)_

New columns on `recipes`:

| Column                  | Type            | Notes                                                                                  |
| ----------------------- | --------------- | -------------------------------------------------------------------------------------- |
| `licence`               | `text` NOT NULL | Closed union: `commise` (the cook licence of `FR-010`), `cc-by-4.0`. Default `commise` |
| `licence_version`       | `text` NOT NULL | The version of that licence, for example `4.0`, or the terms version                   |
| `photo_licence`         | `text` NOT NULL | Same union, default `commise`. A separate choice (`FR-010`)                            |
| `photo_licence_version` | `text` NOT NULL |                                                                                        |

_(Added, Owner ruling, 2026-11-15.)_ The instructions of a Commise-written public version are not a cook's choice. They
carry CC BY-SA 4.0, credited "Commise and contributors" (spec `FR-078`), wherever that version is served.

- `cc-by-4.0` is accepted only on a label 1 recipe whose 020 check passed, from an adult account. One pure Policy
  decides it at write time, in the write's transaction. A CHECK cannot read the derived label.
- `recipe_licence_grants` is an append-only history: `recipe_id`, `scope` (`text` or `photos`), `licence`,
  `licence_version`, `granted_by`, `granted_at`. A CC BY grant cannot be recalled for copies already made, so the
  history is evidence, and a later switch back to `commise` affects new copies only.
- The recipe read contract sends `licence`, `licence_version`, `photo_licence` and `photo_licence_version` to clients.
  Public pages carry the licence in schema.org `license`. That contract change belongs to recipe-service's schema
  package (ADR-0014), not to [contracts/legal-api.md](./contracts/legal-api.md).

## 12. The per-source cap count _(withdrawn)_

Withdrawn. Owner ruling, 2026-11-15: there are no caps on public versions (spec `FR-030a`), so the
`source_card_events` ledger is not built.

## 13. The fetch-signal log (the fetching service, `FR-024a`) _(added 2026-11-03, ADR-0082)_

_(Restored, Owner ruling, 2026-11-15: link import fetches again, `004-FR-064`.)_ Every server fetch of a link import
writes one row (spec `FR-024a`, `004-FR-023`). A device fetch writes none. Publisher opt-outs are spec `FR-081`.

`fetch_signal_records`, one row per server fetch of a page:

| Column                    | Type                   | Notes                                                           |
| ------------------------- | ---------------------- | --------------------------------------------------------------- |
| `id`                      | `uuid` PK              |                                                                 |
| `url`                     | `text` NOT NULL        | The page fetched                                                |
| `fetched_at`              | `timestamptz` NOT NULL |                                                                 |
| `user_agent`              | `text` NOT NULL        | Our honest user-agent string                                    |
| `robots_group`            | `text` NOT NULL        | Closed union: `named`, `star`, `none_found`, `error`            |
| `robots_allows`           | `boolean` NULL         | NULL when no robots.txt was found                               |
| `tdmrep`                  | `text` NOT NULL        | Closed union: `reserved`, `not_reserved`, `none_found`, `error` |
| `tdm_header`              | `text` NOT NULL        | Same union, for the `tdm-reservation` header                    |
| `noai_tag`                | `text` NOT NULL        | Closed union: `noai`, `noimageai`, `both`, `none_found`         |
| `ai_crawler_blocks`       | `text[]` NOT NULL      | The AI crawler groups found blocked. Empty means none found     |
| `content_signal_ai_input` | `text` NOT NULL        | Closed union: `no`, `yes`, `none_found`                         |
| `outcome`                 | `text` NOT NULL        | Closed union: `fetched`, `refused`                              |

- "None found" is a value, never NULL, because the log is our evidence that we looked.
- It holds no cook identifier, so it carries no personal data. It is kept for the `FR-052a` period. The identity
  sweep cannot reach another service's database, so the fetching service runs its own purge on the same period
  (plan task L082-21).

## 14. `restriction_statements` (identity, `FR-018`, `FR-019`) _(added 2026-11-03, ADR-0082)_

A statement of reasons for a restriction that did not start from a notice. It cannot live in `notice_decisions`,
which needs a notice. It reuses the same two-channel delivery (`FR-018a`, `FR-018b`). Recipe-service calls identity
through the existing internal path when it places the restriction.

| Column                 | Type                   | Notes                                                                                                                                                        |
| ---------------------- | ---------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| `id`                   | `text` PK              |                                                                                                                                                              |
| `account_id`           | `text` NOT NULL        | The cook                                                                                                                                                     |
| `content_ref`          | `text` NOT NULL        | An opaque recipe reference                                                                                                                                   |
| `idempotency_key`      | `text` NOT NULL UNIQUE | Set by recipe-service, so a retried call writes one row                                                                                                      |
| `kind`                 | `text` NOT NULL        | Closed union: `refused_to_publish`, `held_for_review`, `not_approved`, `demoted`, `visibility_limited`, `version_withdrawn_opt_out`, `version_hidden_report` |
| `ground`               | `text` NOT NULL        | The provision or terms clause                                                                                                                                |
| `facts`                | `text` NOT NULL        | Substantive                                                                                                                                                  |
| `automated`            | `boolean` NOT NULL     | 020's automated hold is `true`. A person's decision is `false`                                                                                               |
| `redress`              | `text` NOT NULL        | The route to challenge it (`FR-019`)                                                                                                                         |
| `created_at`           | `timestamptz` NOT NULL |                                                                                                                                                              |
| `statement_inapp_at`   | `timestamptz` NULL     |                                                                                                                                                              |
| `statement_email_at`   | `timestamptz` NULL     | Email accepted by the provider                                                                                                                               |
| `challenge_outcome`    | `text` NULL            | Closed union: `upheld`, `reversed`. NULL while open or never challenged                                                                                      |
| `challenge_decided_at` | `timestamptz` NULL     |                                                                                                                                                              |

It is evidence, so it follows the retention rules below like `notice_decisions`.

## 15. Statement kinds (recipe-service, `004-FR-014a`) _(added 2026-11-03, ADR-0082)_

The statement kind becomes a closed union of five values. Shipped migration `0059_recipe_imports.sql` holds only
`authored` and `source` on `recipe_import_items`, and the recipe's own statement must match it.

| Kind           | Meaning                                             | Required with it                                                                                                              |
| -------------- | --------------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------- |
| `authored`     | I wrote this                                        | No citation                                                                                                                   |
| `adapted`      | My own words, with a credit                         | A credit to the source                                                                                                        |
| `source`       | A copy from a web page, book, magazine or paid site | A citation and a source kind: `public_web`, `book`, `magazine`, `paid_site`                                                   |
| `family`       | From a family member or friend, with permission     | `permission_scope = 'commise_and_web'`. The giver's credit is optional, and present only with `giver_credit_permitted = true` |
| `publicDomain` | Old text under the curator grant                    | The curator grant and a section 10 record. Never declarable by a cook                                                         |

- **Expand-first.** The migration adds the values and the columns and widens the CHECKs. It renames nothing and
  removes nothing. `source_kind` gains `magazine`.
- `family` requires the permission to cover the open web. A family statement that does not is not accepted.
- Renaming a value later is a wire change, so the names are fixed here (ADR-0077's register of one-way doors).
- _(amended 2026-11-03, owner ruling O16, ADR-0082)_ `authored` gains an optional **own origin**: the page or account
  address the cook says is theirs ("This is my recipe, from my site or account", `004-FR-014a` statement 1a). It adds
  no sixth kind. The site claim is NOT stored on the statement or the recipe. 020 reads the claim live, and its outcome
  cites the claim by opaque id (`020-FR-012g`). At account erasure, the outcome on a recipe the cook leaves public keeps only that a site claim cleared it and the date it was cleared, with no claim id (`FR-069`, owner ruling 2026-11-26). An outcome a linked social account cleared follows the same rule, with no link id, and no 020 record on a kept recipe keeps the cook's app id (`020-FR-063`). The column name is plan work for `staff-architect`, and it is an
  expand-first change like the rest of this section.

---

## 16. Recipe hides (recipe-service, `021-FR-002` rule 8) _(added 2026-11-21, owner rulings)_

The recipe hide record holds every hide that closes a public recipe under rule 8 while a request or a send is open.
Its schema is owed to the 016 plan.

- **Service**: recipe-service, because rule 8 is read there.
- **Writers**, one row per (recipe, writer):
    - `authorRequest`: the `FR-016` proof hide;
    - `erasureNotice`: the closure plan U4b hide, on kept recipes until the notice email is sent.
- **Release**: a writer deletes only its own row: the staff decision (`FR-017a`) or the send. Rule 8 closes the recipe while any row exists.
    - A bounce, or a missing address for any reason other than an earlier closure, takes the recipes down instead (`FR-012a`).
    - An account closed earlier gets no `erasureNotice` row.
- **Cache**: a new row, and the marker write, reach a cached public page within `003A-FR-013`'s 300 s. No purge runs, and that window is accepted (`021-FR-007`).
- **Reader**: the rule 8 reading, one Specification in two forms (a TypeScript predicate and SQL text, with a parity test, as ADR-0074 §1 places the hold). It is read by `contentOpen` and, for every viewer who does not own the recipe, by `isRecipeViewableBy` and its SQL twins (detail, Discover, search, collections). The owner's own view is unchanged.
- It holds the recipe id and the writer, and no time and no person. Each writer's clock lives on its own record (the notice's `decision_due_at`, the erasure job's `notice_sent_at`), because a time here would group one erasure's rows.
- It covers temporary hides only. Rule 8 also reads 016's notice and action decisions, which restrict or remove a recipe.

## Cross-cutting rules

**Retention** (`FR-052`). Every table here outlives the content or account it describes where the row _is_ the
evidence of a decision. Concretely: `terms_acceptances`, `notices`, `notice_decisions`, `counter_notices` and
`infringement_strikes` (and, from 2026-11-03, `restriction_statements`) survive the erasure of the account they reference, retaining the account id as an
opaque key with no personal data attached. `consents`, `age_assurances` and `data_export_requests` are erased
with the account. This split is the one place where erasure and evidence pull against each other, and it is
resolved deliberately rather than by default — `FR-037` requires telling the user what was retained and why.

**Attestations and source records** _(added, Owner ruling, 2026-11-15)_. A statement, a confirmation (each with
its wording version) and the source evidence on a recipe are append-only (spec `FR-073`, `FR-076`, `FR-079`), except the erasure's removal of a cook's own site URL (spec `FR-037`). An
attestation is kept while its recipe is public, plus 6 years. At account erasure, the owner id on a recipe the cook
leaves public, and on its attestations, is replaced with a token made for that one recipe from the erasure's receipt code, so it links to no other record and no other recipe (`FR-037`).

**Publishing age** _(added, Owner ruling, 2026-11-15)_. Section 3's `floor_met` must record `16` before an account may
publish (spec `FR-072`). An account with only a `13` record uses the app privately.

**Retention period** (`FR-052a`–`FR-052c`). Surviving records are purged **3 years after the decision they
evidence** — the period in which a claim about the decision can still be brought. `notices.reporter_name` and `notices.reporter_email` are pseudonymised
much earlier, once the counter-notice window on that notice closes, since a third-party reporter's contact
details serve no purpose past the dispute. A purge is suspended only by an explicit, recorded legal hold. This
implies one scheduled sweep and a `legal_hold` marker on the records it can skip — the sweep is a task, and
its absence would be silent.

**The compliance history query** (`SC-004`, `FR-053`). "Who published this, under which terms version, with
what attestation, through which channel, with what provenance, and has any notice been actioned against it"
spans identity (acceptance, notices) and recipe-service (attestation, channel, provenance). It is served as
**one record assembled by identity**, calling recipe-service through the existing internal path — not as a
join across databases, which ADR-0006's per-PR logical databases make impossible anyway.

**Migrations** (ADR-0022). The new tables ship as numbered SQL in
`packages/services/identity/src/database/migrations/`, applied by `IdentityServiceStack`'s in-stack Trigger
whose `executeBefore` is derived from the construct tree. **Expand-first**: every migration in this feature is
additive, so none of it constrains a later contracting release.
