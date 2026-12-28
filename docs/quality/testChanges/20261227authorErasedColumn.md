# Test change: the recipes table gets the erasure marker column (003A)

TEST-CHANGE: `packages/services/recipe-service/src/database/__tests__/schema.test.ts`

- kind: assertionEdit
- reason: migration 0104 adds `recipes.author_erased`, so the expected column set of `recipes` gains that one column. No
  other expected value changes.
- coverage: this test. With the column left out of the model, the `recipes` row fails on the column set.
- reviewer: qse

TEST-CHANGE: `packages/tools/repoGuards/__tests__/integrationSubjectRole.test.ts`

- kind: specialCase
- reason: the new LOCAL e2e suite `recipeAuthorErased.e2e.test.ts` creates and force-drops a scratch database at migration
  0103 to apply 0104 over it, which only the stand-in master can do, so the guard's list of such files gains it.
- coverage: the same guard. With the list line left out, it fails and names the new file.
- reviewer: qse
