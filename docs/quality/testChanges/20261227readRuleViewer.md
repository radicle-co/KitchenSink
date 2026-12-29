# Test change: the read rule takes a viewer (003A-U0)

TEST-CHANGE: `packages/services/recipe-service/src/recipes/domain/__tests__/recipeVisibility.test.ts`

- kind: assertionEdit
- reason: `isRecipeViewableBy` takes a viewer (`anonymous`, or `user` with an id) in place of a bare id, so each call in
  the test changes its argument. Every row keeps its recipe, its reader and its expected answer. One assertion is new for
  each live row of the shared table: a signed-out reader gets what another cook gets.
- coverage: this test, `packages/services/recipe-service/__tests__/integration/recipes/recipeVisibilityViewer.integration.test.ts`
  and `recipeReadRule.integration.test.ts`. Planted defects: with a signed-in viewer treated as anonymous, both files and
  this test fail; with an anonymous viewer treated as the owner, this test fails.
- reviewer: qse
