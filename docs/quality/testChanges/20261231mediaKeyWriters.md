# Test change: photo and archive addresses use the media keys

TEST-CHANGE: `packages/services/recipe-service/src/photos/__tests__/photos.service.test.ts` blob=b0e9caca2e6e33e0e0b9a859ee0a048d47c30041

- kind: assertionEdit
- reason: photo addresses are built from the media keys of the recipe, so confirm and upload-url rows expect that form; the non-owner row of confirm sends a key that passes the prefix check; a removal fault is expected in its report form.
- coverage: this file. Containment rows are red when confirm compares another prefix; the key rows were red before the service used the keys; the removal row is red when the error is reported as thrown.
- reviewer: qse

TEST-CHANGE: `packages/services/recipe-service/src/photos/__tests__/photos.storage.test.ts` blob=bae219292ed3d5f788083986a19b4e95794760a9

- kind: assertionEdit
- reason: a refusal of the store is expected as the adapter's own error, not as the client's object.
- coverage: this file, the table of the four operations: red before the adapter made that error.
- reviewer: qse

TEST-CHANGE: `packages/services/recipe-service/tests/e2e/photos/upload.e2e.test.ts` blob=747053093148b97b939b6f74e978e8bddee56b84

- kind: assertionEdit
- reason: the address holds neither the recipe id nor the owner id.
- coverage: this file. Red with the two keys swapped in recipeMediaPrefix (1 of 5).
- reviewer: qse

TEST-CHANGE: `packages/services/recipe-workers/src/handlers/__tests__/versionArchiveWorker.test.ts` blob=33d3ffde59f52520938762aa8d937402539e679d

- kind: assertionEdit
- reason: the address is built from the media keys and the loaded row; a refused write is expected without the client's text; the rows of the removed function snapshotObjectKey are gone.
- coverage: this file, rows of the handler (address, no keys, version number of the row, refused write). The new rows were red before the change.
- reviewer: qse

TEST-CHANGE: `packages/services/recipe-workers/tests/e2e/archive/archive.e2e.test.ts` blob=b48037606ffde05ad228cfcad029c89376266f01

- kind: assertionEdit
- reason: the expected address has the two media keys.
- coverage: this file; tests/e2e/erasure/mediaKeyErasure.e2e.test.ts, the row of the real archive worker, red with the keys swapped.
- reviewer: qse

TEST-CHANGE: `packages/services/recipe-workers/tests/e2e/archive/archiveErasureGuard.e2e.test.ts` blob=dec986d734f28134f746eb07a45086b3135ea4e0

- kind: assertionEdit
- reason: the address is spelled from the two keys; snapshotObjectKey is removed.
- coverage: this file.
- reviewer: qse

TEST-CHANGE: `packages/services/recipe-workers/tests/e2e/erasure/s3Erasure.e2e.test.ts` blob=38ad991885a4217fd7857091bcc4cc728f69aeda

- kind: removal
- reason: the row that wrote and read a snapshot at an address it built itself called the removed function snapshotObjectKey.
- coverage: tests/e2e/archive/archive.e2e.test.ts, which writes and reads a real object at the new address.
- reviewer: qse

TEST-CHANGE: `packages/services/recipe-workers/tests/e2e/erasure/mediaKeyErasure.e2e.test.ts` blob=78bf28eb4130926a0384da05ce9abdbbf42c7668

- kind: removal
- reason: migration 0117 refuses a removed id with no entry, so the row that planted one and ran the repair text of ADR-0064 is gone with that text; other rows now plant a null entry; new rows use the real archive worker and an unknown key.
- coverage: recipe-service tests/e2e/database/erasureJobKeysRequired.e2e.test.ts (the refusal, red with the CHECK vacuous) and recipe-workers `src/common/__tests__/removedRecipeObjects.test.ts`, "refuses an id that no job has an entry for".
- reviewer: qse

TEST-CHANGE: `packages/services/recipe-workers/tests/e2e/erasure/erasureOrphanSweep.e2e.test.ts` blob=b4a46eaa9e3cb85a08204088bd5264e8c6b7a43e

- kind: assertionEdit
- reason: the seeded job holds a null entry for each removed id, as 0117 requires. No assertion changed.
- coverage: this file.
- reviewer: qse

TEST-CHANGE: `packages/services/recipe-workers/tests/e2e/erasure/repeatedErasure.e2e.test.ts` blob=443989387e27028ce76a681ca46ce51865eb0f31

- kind: assertionEdit
- reason: the planted job holds a null entry for its removed id, as 0117 requires. No assertion changed.
- coverage: this file.
- reviewer: qse

TEST-CHANGE: `packages/shared/recipe-core/src/__tests__/recipeObjectKeys.test.ts` blob=ab5394a792f5cf98a85b7dd342beb978e996bd2e

- kind: assertionEdit
- reason: the photo builders take the media keys of a recipe; rows of the owner-id photo form are replaced, and the thumbnail row of another owner is folded into the prefix row.
- coverage: this file: the literal address row and the prefix rows. Red before the builders took the keys.
- reviewer: qse

TEST-CHANGE: `packages/shared/recipe-core/src/__tests__/cdnInvalidation.test.ts` blob=05297c493f7ddca9fddb6b603474ee33a71945bb

- kind: assertionEdit
- reason: the photo builders take the media keys of a recipe.
- coverage: this file.
- reviewer: qse

TEST-CHANGE: `packages/tools/repoGuards/__tests__/integrationSubjectRole.test.ts` blob=daecc14a5fc574d4e7a680db37ea133cb75e7e80

- kind: loosen
- reason: the new migration suite seeds rows and runs migrations as the server owner, so it joins MASTER_CONSUMERS; it asserts the refusals as the service role.
- coverage: recipe-service tests/e2e/database/erasureJobKeysRequired.e2e.test.ts, the three rows of the service role.
- reviewer: qse
