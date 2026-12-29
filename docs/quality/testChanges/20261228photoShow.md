# Test change: an answer shows a copy of a photo, or no photo

TEST-CHANGE: `packages/services/recipe-service/src/photos/__tests__/photoView.test.ts`

- kind: assertionEdit
- reason: a photo shows its large copy, else its small one. A row with neither is in no list and is no cover.
- coverage: this file, one row for each case of the gallery and of the cover.
- reviewer: qse

TEST-CHANGE: `packages/services/recipe-service/src/recipes/__tests__/recipes.service.test.ts`

- kind: assertionEdit
- reason: the recipe read shows the large copy in the gallery, and its cover is the small copy of the first photo that has one.
- coverage: the cover rows of this file.
- reviewer: qse

TEST-CHANGE: `packages/services/recipe-service/src/photos/__tests__/photos.service.test.ts`

- kind: assertionEdit
- reason: the answer of the last step names the large copy, and a JPEG. Rows that stand for a photo with no copy now say so for both names.
- coverage: this file.
- reviewer: qse

TEST-CHANGE: `packages/services/recipe-service/src/collections/dal/__tests__/collections.memberSummaries.test.ts`

- kind: assertionEdit
- reason: the shared cover rule selects the small copy of the first photo that has one, and no other file.
- coverage: this test, on the SQL that runs.
- reviewer: qse

TEST-CHANGE: `packages/services/recipe-service/tests/e2e/photos/reorder.e2e.test.ts`

- kind: assertionEdit
- reason: a reorder names the photos that are shown. The seeded rows now have a small copy, so they are shown.
- coverage: this file: the three rows as before, and one with a photo that has no copy between two shown ones.
- reviewer: qse

TEST-CHANGE: `packages/services/recipe-service/src/account/__tests__/export.mappers.test.ts`

- kind: assertionEdit
- reason: the export gives the private address of each upload, with its end, and the lasting address of each copy.
- coverage: the mapPhoto rows of this file.
- reviewer: qse

TEST-CHANGE: `packages/services/recipe-service/src/account/__tests__/export.service.test.ts`

- kind: assertionEdit
- reason: the service signs one private address for each photo.
- coverage: this file.
- reviewer: qse

TEST-CHANGE: `packages/services/recipe-service/src/account/__tests__/account.schema.test.ts`

- kind: assertionEdit
- reason: the export service takes the signer of those addresses; no assertion changed.
- coverage: this file, unchanged in what it asserts.
- reviewer: qse

TEST-CHANGE: `packages/services/recipe-service/tests/e2e/account/accountExport.e2e.test.ts`

- kind: assertionEdit
- reason: the address of the upload is the private one.
- coverage: this test, and photoShow.e2e.test.ts, which opens that address.
- reviewer: qse

TEST-CHANGE: `packages/services/recipe-service/tests/e2e/photos/upload.e2e.test.ts`

- kind: assertionEdit
- reason: the answer names the large copy and its content type; the detected type of the upload is read from the row.
- coverage: this file. The row that expects no photo now matches the name of the upload and of each copy.
- reviewer: qse

TEST-CHANGE: `packages/services/recipe-service/tests/e2e/photos/delete.e2e.test.ts`

- kind: assertionEdit
- reason: the three names are worked out from the upload name, because the answer now names a copy.
- coverage: this file, with the same checks on all three files.
- reviewer: qse

TEST-CHANGE: `packages/services/recipe-service/__tests__/integration/photos/photoConfirm.integration.test.ts`

- kind: fixtureEdit
- reason: the shared photo row now has both copies, so a row that stands for a photo with no copy says so for both.
- coverage: the same row, with the same expected 409.
- reviewer: qse

TEST-CHANGE: `packages/services/recipe-service/tests/e2e/collections/memberSummaries.e2e.test.ts`

- kind: assertionEdit
- reason: a cover is a small copy; a photo with no copy gives no cover.
- coverage: this file: the same counts, order and cap, and one row for a photo with no copy.
- reviewer: qse

TEST-CHANGE: `packages/services/recipe-service/tests/e2e/recipes/softDelete.e2e.test.ts`

- kind: assertionEdit
- reason: the answer names the large copy, so the upload name is read from the row.
- coverage: this test, which now checks that both the upload and the large copy are kept.
- reviewer: qse

TEST-CHANGE: `packages/services/recipe-service/tests/e2e/contract/photosContract.e2e.test.ts`

- kind: assertionEdit
- reason: the answer names the large copy and its content type.
- coverage: this file.
- reviewer: qse
