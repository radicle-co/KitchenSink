# 0108: A bulk-import item can state "From another person"

- **Status:** Accepted
- **Date:** 2026-12-08
- **Amends:** [ADR-0072](0072-bulk-recipe-import.md) §9, the statement list. An import item may store a third statement,
  `fromPerson`. Every other part stands.
- **Relates to:** [ADR-0077](0077-recipe-rights-label-linked-cards-and-outside-copy-checks.md),
  [ADR-0095](0095-a-recorded-source-is-kept-and-a-recipe-is-public-only-with-a-statement.md) section 4,
  [ADR-0097](0097-a-recipe-has-one-state-model-and-only-commise-changes-a-confirmed-source.md) Decision 2,
  [ADR-0035](0035-schema-stacks-decoupled-from-service-deploys.md).
- **Drivers:** owner ruling 2026-12-07 ("build it, ship it unreachable"); spec 004 statement 6.

## Context

ADR-0077's amendment and ADR-0097 already say a recipe the cook states is from another person is saved private, uses a
slot, and has no public path for now. A recipe's own `statement` and the save path (`resolveStatementProvenance`) already
carry `fromPerson`. The bulk import never stored it: the `statement_kind` CHECK on `recipe_import_items` and the
request and view schemas admitted only `authored` and `source`.

## Decision

1. **A third stored kind in the same columns.** `recipe_import_items.statement_kind` admits `authored`, `source` and
   `fromPerson`. A new CHECK `recipe_import_items_statement_from_person` requires `citation` and `source_kind` to be NULL for
   it. Migration 0101 widens the CHECK and adds the new one, both `NOT VALID`; 0102 validates them.
2. **A wire member.** The import's request statement gains a strict `fromPerson` member (no citation, no other key). The
   response statement gains a loose one, so a reader tolerates a newer server's field. The member is on every route that takes
   a statement, because they share one schema.
3. **Mappers are exhaustive switches.** `columnsOfStatement` and `statementOfColumns` have no default branch, so a new kind
   is a compile error. A stored `fromPerson` row holding a citation or a source kind throws.
4. **Nothing else changes.** The save makes a private recipe with `statement_kind = 'fromPerson'` and uses a slot (the limit
   stays Nova's `FREE_PRIVATE_SLOT_LIMIT`). A Public request is refused as for every import item. The import writes no
   attestation row, adds no wording and no screen: those belong to the paste team and 003B.

## Consequences

- **Unreachable on purpose.** No app calls `/api/v1/import`, so no cook can store `fromPerson` yet.
- **The contract classifier says BREAKING, on both sides.** `classifyContractChanges` runs with no `directions`, so an added
  union member counts as read by both sides, and it reports `union-member-added` as BREAKING on the request schemas and the
  view schemas. That is the expected verdict, not a defect. What protects an older reader is the `unrecognised` preprocess
  arm of the view schema, the server deploying first with the schema stack ahead of it (DD16), and nothing live calling the
  route. The full output is in the PR.
- **Rollback.** Once a `fromPerson` row exists, an older service throws on the unknown kind and that import's view answers 500. This holds only while nothing calls the route, which is the case.
- **Deploy order:** schema stack and migrations, then the service (DD16).
