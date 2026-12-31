# Test change: an import item has a channel and three counters

TEST-CHANGE: `packages/services/recipe-service/src/database/__tests__/schema.test.ts` blob=d3820dfb45b91993eb76aacc3c193e0ae93c377a

- kind: assertionEdit
- reason: the table `recipe_import_items` has four new columns, and this test compares its whole column list.
- coverage: this file. It names the type of each new column, and that none can be empty.
- reviewer: qse

TEST-CHANGE: `packages/services/recipe-service/tests/e2e/import/importSchema.e2e.test.ts` blob=91302a517e0bd1d8896fa0df8edd0856c7ad6d53

- kind: assertionEdit
- reason: the same four columns, in the list that is read from a real database.
- coverage: this file, and `importItemChannel.e2e.test.ts` for the rules of the columns.
- reviewer: qse

TEST-CHANGE: `packages/services/recipe-service/src/database/__tests__/importSchemaParity.test.ts` blob=f330f4d72f22919b9ef69de36ad9952cfa990f91

- kind: assertionEdit
- reason: the `statement_kind` test became a row of a table, so that `channel` uses the same scan of the migrations. Its assertions are the same.
- coverage: this file. Red with one more value in either list, and red with one more value in the database rule for `channel`.
- reviewer: qse

TEST-CHANGE: `packages/tools/repoGuards/__tests__/integrationSubjectRole.test.ts` blob=fa28e41ff7148ea16c9fd57f525dce204583529f

- kind: specialCase
- reason: the exact list of files that may use the stand-in master role has one more file, `importItemChannel.e2e.test.ts`. It makes a scratch database at an older migration, and applies the new ones over rows that exist.
- coverage: this file. The list is exact, so a file that is not named still fails.
- reviewer: qse
