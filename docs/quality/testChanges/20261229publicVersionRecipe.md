# Test change: a recipe can be a public version

TEST-CHANGE: `packages/services/recipe-service/src/database/__tests__/schema.test.ts` blob=45220f82b92470d7a3ecd055b7cdfd9bb050c365

- kind: assertionEdit
- reason: the exact list of columns of `recipes` gains the six columns of migration 0112.
- coverage: this file. A column that is missing, not listed, or of another type fails.
- reviewer: qse

TEST-CHANGE: `packages/tools/repoGuards/__tests__/heldFromReadersKeepsFromPerson.test.ts` blob=cf2871056a98307dd10b76b6d678547549ce2fb4

- kind: assertionEdit
- reason: the read rule has a fifth term, so the guard names each of the five terms and not only the from-person term. The earlier rows stay as they were.
- coverage: this file. Each of the other four terms has a row where it is missing, a row where it is only in a comment, and a row where it is only in a string literal. One more row has a body that never reads the bound list of private-only keys.
- reviewer: qse

TEST-CHANGE: `packages/services/recipe-service/tests/e2e/database/recipeOrigin.e2e.test.ts` blob=b131252675c2a2306743d75c8139ae092b34f386

- kind: fixtureEdit
- reason: a public version must name its source record, its page key and its credit, so the setup writes them.
- coverage: this file. No assertion changes. `publicVersionRecipe.e2e.test.ts` has a row for each new rule.
- reviewer: qse

TEST-CHANGE: `packages/services/recipe-service/tests/e2e/database/recipeOriginExpand.e2e.test.ts` blob=f4d417de434017b01471ce1e7788b14de298b3c1

- kind: fixtureEdit
- reason: the same three values in the setup of one recipe.
- coverage: this file. No assertion changes.
- reviewer: qse

TEST-CHANGE: `packages/services/recipe-service/tests/e2e/database/publicVersionTables.e2e.test.ts` blob=df028bfbded58d0a3bb1c7b4164eb7a9804dd6ce

- kind: fixtureEdit
- reason: the local helper that inserts a source record moves to `tests/support/insertSourceRecord.ts`, with the same values.
- coverage: this file. No assertion changes.
- reviewer: qse

TEST-CHANGE: `packages/services/recipe-workers/tests/e2e/erasure/publicVersionJobErasure.e2e.test.ts` blob=c5d908a18392029f7886216f2f5c946ec75efb9a

- kind: fixtureEdit
- reason: the local helper that inserts a source record moves to `insertSourceRecord.ts` in the same folder, with the same statement.
- coverage: this file. No assertion changes.
- reviewer: qse

TEST-CHANGE: `packages/tools/repoGuards/__tests__/integrationSubjectRole.test.ts` blob=16308fee4d90e9530a1e3a71553d71a5c28d6850

- kind: specialCase
- reason: the exact list of files that may use the stand-in master role has one more file, `publicVersionRecipe.e2e.test.ts`. It makes a scratch database at an older migration, and applies the new ones over rows that exist.
- coverage: this file. The list is exact, so a file that is not named still fails.
- reviewer: qse

TEST-CHANGE: `packages/services/recipe-service/src/database/__tests__/storageCapacity.test.ts` blob=9a688e8b9812eeb58aa8df758b4eabaa5e8c6e54

- kind: specialCase
- reason: the list of columns that no request can fill has one more entry, `recipes.public_attempts`. The server counts it.
- coverage: this file. A column with no entry fails. The database holds the value between 0 and 3, and `publicVersionRecipe.e2e.test.ts` has a row on each side of both limits.
- reviewer: qse

TEST-CHANGE: `packages/services/recipe-service/tests/e2e/database/importItemChannel.e2e.test.ts` blob=9055b64e86088fcc02776fcc1ea736127470d84d

- kind: fixtureEdit
- reason: the local helper that applies the migrations up to one file moves to `tests/support/migrateThrough.ts`, with the same steps. A second file uses it.
- coverage: this file. No assertion changes.
- reviewer: qse
