# Object key builders renamed

The owner-id key builders in `@kitchensink/recipe-core` have new names, and the archive key takes a finished recipe
prefix. Each file below changes an import, a called name, an argument or a comment. No expected value changes.

- TEST-CHANGE: packages/shared/recipe-core/src/**tests**/recipeObjectKeys.test.ts
- TEST-CHANGE: packages/shared/recipe-core/src/**tests**/cdnInvalidation.test.ts (the path builder takes a finished prefix)
- TEST-CHANGE: packages/services/recipe-service/src/photos/**tests**/photos.service.test.ts
- TEST-CHANGE: packages/services/recipe-service/src/versions/**tests**/versions.service.test.ts
- TEST-CHANGE: packages/services/recipe-service/tests/e2e/versionArchiveFallback.e2e.test.ts
- TEST-CHANGE: packages/services/recipe-workers/src/common/**tests**/messages.schema.test.ts
- TEST-CHANGE: packages/services/recipe-workers/src/handlers/**tests**/accountErasureWorker.test.ts
- TEST-CHANGE: packages/services/recipe-workers/src/handlers/**tests**/archiveSweeper.test.ts
- TEST-CHANGE: packages/services/recipe-workers/src/handlers/**tests**/erasureOrphanSweeper.test.ts
- TEST-CHANGE: packages/services/recipe-workers/src/handlers/**tests**/versionArchiveWorker.test.ts
- TEST-CHANGE: packages/services/recipe-workers/tests/e2e/erasure/accountErasure.e2e.test.ts
- TEST-CHANGE: packages/services/recipe-workers/tests/e2e/erasure/cdnInvalidation.e2e.test.ts
- TEST-CHANGE: packages/services/recipe-workers/tests/e2e/erasure/erasureOrphanSweep.e2e.test.ts
- TEST-CHANGE: packages/services/recipe-workers/tests/e2e/erasure/repeatedErasure.e2e.test.ts
- TEST-CHANGE: packages/services/recipe-workers/tests/e2e/erasure/s3Erasure.e2e.test.ts
- TEST-CHANGE: packages/services/recipe-workers/tests/e2e/erasure/testPrincipalReset.e2e.test.ts

## The media keys add a table and two columns

The pinned schema rows gain the new columns. The two coverage guards count one more user-bearing table (16 to 17) and
name it: kept by ruling for erasure, and left alone by the test reset.

- TEST-CHANGE: packages/services/recipe-service/src/database/**tests**/schema.test.ts
- TEST-CHANGE: packages/services/recipe-service/src/database/**tests**/storageCapacity.test.ts
- TEST-CHANGE: packages/tools/repoGuards/**tests**/erasureSweepCoverage.test.ts
- TEST-CHANGE: packages/tools/repoGuards/**tests**/testResetSweepCoverage.test.ts
