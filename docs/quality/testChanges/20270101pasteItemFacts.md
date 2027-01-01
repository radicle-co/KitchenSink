# A pasted item's facts and the statement's wording (003B-B3c)

TEST-CHANGE: `packages/services/recipe-service/src/recipes/__tests__/recipes.schema.test.ts` blob=4d1331b50f8c2950e2cbd530ccbcae8d5a40df2a

- kind: assertionEdit
- reason: the import statement now takes the wording the cook saw, so a web statement with a wording parses.
- coverage: this file, and the wording rows of `recipes/__tests__/import.schema.test.ts`. The old assertion failed on the
  new schema, and the new one fails on the old schema.
- reviewer: qse

TEST-CHANGE: `packages/services/recipe-service/tests/e2e/import/importPaste.e2e.test.ts` blob=017682c3d5d14dd0796293f1dcee0f30d263fb64

- kind: assertionEdit
- reason: the row that spends one unit now pastes with the page's facts and also proves that the save clears them.
- coverage: this file. Red with `evidence: null` taken out of `claimSave`.
- reviewer: qse

TEST-CHANGE: `packages/tools/repoGuards/__tests__/integrationSubjectRole.test.ts` blob=bc91b4b57958ae4721b87dfae2032c79ac79b764

- kind: specialCase
- reason: the new LOCAL suite builds a scratch database of its own to apply the migration over existing rows.
- coverage: this guard. It is red for that suite without its entry, and for any other file that reaches the master.
- reviewer: qse

TEST-CHANGE: `packages/services/recipe-service/src/database/__tests__/schema.test.ts` blob=1e088eda1cc96798b2fdf4244f90103685b5bd02

- kind: assertionEdit
- reason: the item table has three new columns, and this is its exact list.
- coverage: this file. A column added or dropped without the list fails it.
- reviewer: qse

TEST-CHANGE: `packages/services/recipe-service/tests/e2e/import/importSchema.e2e.test.ts` blob=832e9e4d766ce0bb3f657cde88f40ef2255b4c63

- kind: assertionEdit
- reason: the migrated item table has three new columns, and this is its exact list.
- coverage: this file, against a real database.
- reviewer: qse
