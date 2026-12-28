# Object key builders renamed

The owner-id key builders in `@kitchensink/recipe-core` have new names, and the archive key takes a finished recipe
prefix. Each file below changes an import, a called name, an argument or a comment. No expected value changes.

- TEST-CHANGE: `packages/shared/recipe-core/src/__tests__/recipeObjectKeys.test.ts`
- TEST-CHANGE: `packages/shared/recipe-core/src/__tests__/cdnInvalidation.test.ts` (the path builder takes a finished prefix)
- TEST-CHANGE: `packages/services/recipe-service/src/photos/__tests__/photos.service.test.ts`
- TEST-CHANGE: `packages/services/recipe-service/src/versions/__tests__/versions.service.test.ts`
- TEST-CHANGE: `packages/services/recipe-service/tests/e2e/versionArchiveFallback.e2e.test.ts`
- TEST-CHANGE: `packages/services/recipe-workers/src/common/__tests__/messages.schema.test.ts`
- TEST-CHANGE: `packages/services/recipe-workers/src/handlers/__tests__/accountErasureWorker.test.ts`
- TEST-CHANGE: `packages/services/recipe-workers/src/handlers/__tests__/archiveSweeper.test.ts`
- TEST-CHANGE: `packages/services/recipe-workers/src/handlers/__tests__/erasureOrphanSweeper.test.ts`
- TEST-CHANGE: `packages/services/recipe-workers/src/handlers/__tests__/versionArchiveWorker.test.ts`
- TEST-CHANGE: `packages/services/recipe-workers/tests/e2e/erasure/accountErasure.e2e.test.ts`
- TEST-CHANGE: `packages/services/recipe-workers/tests/e2e/erasure/cdnInvalidation.e2e.test.ts`
- TEST-CHANGE: `packages/services/recipe-workers/tests/e2e/erasure/erasureOrphanSweep.e2e.test.ts`
- TEST-CHANGE: `packages/services/recipe-workers/tests/e2e/erasure/repeatedErasure.e2e.test.ts`
- TEST-CHANGE: `packages/services/recipe-workers/tests/e2e/erasure/s3Erasure.e2e.test.ts`
- TEST-CHANGE: `packages/services/recipe-workers/tests/e2e/erasure/testPrincipalReset.e2e.test.ts`

## The media keys add a table and two columns

The pinned schema rows gain the new columns. The two coverage guards count one more user-bearing table (16 to 17) and
name it: kept, with a reason, for erasure, and left alone by the test reset.

- TEST-CHANGE: `packages/services/recipe-service/src/database/__tests__/schema.test.ts`
- TEST-CHANGE: `packages/services/recipe-service/src/database/__tests__/storageCapacity.test.ts`
- TEST-CHANGE: `packages/tools/repoGuards/__tests__/erasureSweepCoverage.test.ts`
- TEST-CHANGE: `packages/tools/repoGuards/__tests__/testResetSweepCoverage.test.ts`

## The sweep reaches both key forms

`eraseRecipeObjects` is gone and its rows run on `sweepRecipeObjects`. The two blank-id rows are deleted: the refusal
is now made where the prefixes are made, and `removedRecipeObjects.test.ts` holds it. A failed call's expected text is
the worker's own, because the storage's message can name an object.

In `repeatedErasure.e2e.test.ts` the helper that fails a run now names a missing bucket for both media and archive. A
recipe's two buckets are swept at the same time, so one missing bucket would leave the other emptied by the failed run,
and no case could then tell that a later run skipped it. Its expectations do not change.

- TEST-CHANGE: `packages/services/recipe-workers/src/handlers/__tests__/accountErasureWorker.test.ts`
- TEST-CHANGE: `packages/services/recipe-workers/src/handlers/__tests__/erasureOrphanSweeper.test.ts`
- TEST-CHANGE: `packages/services/recipe-workers/tests/e2e/erasure/accountErasure.e2e.test.ts`
- TEST-CHANGE: `packages/services/recipe-workers/tests/e2e/erasure/cdnInvalidation.e2e.test.ts`
- TEST-CHANGE: `packages/services/recipe-workers/tests/e2e/erasure/erasureOrphanSweep.e2e.test.ts`
- TEST-CHANGE: `packages/services/recipe-workers/tests/e2e/erasure/repeatedErasure.e2e.test.ts`
- TEST-CHANGE: `packages/services/recipe-workers/tests/e2e/erasure/s3Erasure.e2e.test.ts`

## Version reads ask both key forms

The two `versionArchiveKey(row)` rows of `versions.service.test.ts` are deleted with the function; their two strings
are asserted in `recipeObjectKeys.test.ts`. The archive fallback row now answers no object for the media-key form
first, and every construction passes a media-keys reader.

- TEST-CHANGE: `packages/services/recipe-service/src/versions/__tests__/versions.service.test.ts`

In the integration tier the recipe delete now returns the media key, the list read is the records query, and each
recipe with a key is listed four times, not twice.

- TEST-CHANGE: `packages/services/recipe-workers/__tests__/integration/accountErasureHandler.integration.test.ts`
- TEST-CHANGE: `packages/services/recipe-workers/__tests__/integration/accountErasureHeld.integration.test.ts`

The mocks of `repeatedErasure.e2e.test.ts` moved, unchanged in behaviour, to `erasureHarness.ts`, which the new
media-key e2e shares. That file's entry above covers it.

The media-keys e2e applies its two migrations over rows that exist, on a scratch database, so it joins the files that
may reach the stand-in master.

- TEST-CHANGE: `packages/tools/repoGuards/__tests__/integrationSubjectRole.test.ts`

Comments only, no assertion: they named a function that is gone.

- TEST-CHANGE: `packages/services/recipe-workers/infra/__tests__/RecipeWorkersStack.test.ts`
