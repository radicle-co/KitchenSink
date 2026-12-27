# Test change: eight LOCAL e2e tests whose fixtures went stale

No assertion changed. Each file's setup built a state that production cannot produce, so the tests failed before they
reached their assertions. No source file changed.

TEST-CHANGE: `packages/services/identity/tests/e2e/bylineSnapshot.e2e.test.ts`

- kind: assertionEdit
- reason: `patchUserMe` reads the user through `ResolveUserService` before it writes. The stand-in was a bare `vi.fn()`,
  which returned `undefined`. The suite now uses the real `ResolveUserService` on the same database.
- coverage: the same file. With `updatedAt: new Date(0)` planted in `patchUserMe`, the four repaired tests failed.
- reviewer: qse

TEST-CHANGE: `packages/services/recipe-workers/tests/e2e/erasure/sourceCorrectionErasure.e2e.test.ts`

- kind: assertionEdit
- reason: the setup recorded an old answer of `user_created` with the statement `source` and no kind. Migration 0087
  refuses that recipe (`recipes_statement_kind_pairs_source_kind`), so staff can never correct one, and since migration
  0103 the correction table refuses it too. The setup now records a correction from a stated web page.
- coverage: the same file. With the correction relabel turned off in `eraseRecipeRows`, "relabels a staff account" and
  "refuses the relabel" failed. With its recipe delete turned off, "removes the correction records" failed. The refusal
  of the old input is proven in recipe-service's `recipeSourceLock.e2e.test.ts`.
- reviewer: qse

TEST-CHANGE: `packages/services/recipe-workers/tests/e2e/erasure/testPrincipalReset.e2e.test.ts`

- kind: assertionEdit
- reason: the setup put the principal's private food on a bystander's published public recipe, which migration 0064
  refuses. The line is now on the bystander's private clone.
- coverage: the same file. With the `NOT EXISTS` guard removed from the reset's `food_lookups` delete, the test failed
  on the foreign key `ingredients_food_lookup_id_fkey`.
- reviewer: qse
