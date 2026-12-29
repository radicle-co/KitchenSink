# Test change: an answer shows a copy of a photo, or no photo

TEST-CHANGE: `packages/services/recipe-service/src/photos/__tests__/photoView.test.ts` blob=7c6b60dbba5a1c89b253803e7c4c083cd41664a9

- kind: assertionEdit
- reason: a photo shows its large copy, else its small one. A row with neither is in no list and is no cover.
- coverage: this file, one row for each case of the gallery and of the cover.
- reviewer: qse

TEST-CHANGE: `packages/services/recipe-service/src/recipes/__tests__/recipes.service.test.ts` blob=46f80c3ad7efd2e40caadbe4e3daf420bbe6af5e

- kind: assertionEdit
- reason: the recipe read shows the large copy in the gallery, and its cover is the small copy of the first photo that has one.
- coverage: the cover rows of this file.
- reviewer: qse

TEST-CHANGE: `packages/services/recipe-service/src/photos/__tests__/photos.service.test.ts` blob=0962cd5094e6f4fa902def47514f8879994e34e0

- kind: assertionEdit
- reason: the answer of the last step names the large copy, and a JPEG. Rows that stand for a photo with no copy now say so for both names.
- coverage: this file.
- reviewer: qse

TEST-CHANGE: `packages/services/recipe-service/src/collections/dal/__tests__/collections.memberSummaries.test.ts` blob=3b978d3609683197ad91ea3418a2c0872841983e

- kind: assertionEdit
- reason: the shared cover rule selects the small copy of the first photo that has one, and no other file.
- coverage: this test, on the SQL that runs.
- reviewer: qse

TEST-CHANGE: `packages/services/recipe-service/tests/e2e/photos/reorder.e2e.test.ts` blob=e1756322e9387f97de69fef6900aa4200dec2fec

- kind: assertionEdit
- reason: a reorder names the photos that are shown. The seeded rows now have a small copy, so they are shown.
- coverage: this file: the three rows as before, and one with a photo that has no copy between two shown ones.
- reviewer: qse

TEST-CHANGE: `packages/services/recipe-service/src/account/__tests__/export.mappers.test.ts` blob=b2c584a22fde7fb81317e0f96fc82d20a7dbb3c1

- kind: assertionEdit
- reason: the export gives the private address of each upload, with its end, and the lasting address of each copy.
- coverage: the mapPhoto rows of this file.
- reviewer: qse

TEST-CHANGE: `packages/services/recipe-service/src/account/__tests__/export.service.test.ts` blob=5ac396089396674d908745f60326a20f0b951478

- kind: assertionEdit
- reason: the service signs one private address for each photo.
- coverage: this file.
- reviewer: qse

TEST-CHANGE: `packages/services/recipe-service/src/account/__tests__/account.schema.test.ts` blob=d1d3be60066b5b82ac83250b000e99c4889e1d8e

- kind: assertionEdit
- reason: the export service takes the signer of those addresses; no assertion changed.
- coverage: this file, unchanged in what it asserts.
- reviewer: qse

TEST-CHANGE: `packages/services/recipe-service/tests/e2e/account/accountExport.e2e.test.ts` blob=4a5b6ee88e9fddf7e974febbb02b85d9053ec839

- kind: assertionEdit
- reason: the address of the upload is the private one.
- coverage: this test, and photoShow.e2e.test.ts, which opens that address.
- reviewer: qse

TEST-CHANGE: `packages/services/recipe-service/tests/e2e/photos/upload.e2e.test.ts` blob=a0c41cde485519cc54a7060c71bd0889bb2b489a

- kind: assertionEdit
- reason: the answer names the large copy and its content type; the detected type of the upload is read from the row.
- coverage: this file. The row that expects no photo now matches the name of the upload and of each copy.
- reviewer: qse

TEST-CHANGE: `packages/services/recipe-service/tests/e2e/photos/delete.e2e.test.ts` blob=d2c11ca4c7fc8941ff296d446a567cd365903b06

- kind: assertionEdit
- reason: the three names are worked out from the upload name, because the answer now names a copy.
- coverage: this file, with the same checks on all three files.
- reviewer: qse

TEST-CHANGE: `packages/services/recipe-service/__tests__/integration/photos/photoConfirm.integration.test.ts` blob=ead4bb70d7ae112f3fb6f5ed739e55fd7c5b45a3

- kind: assertionEdit
- reason: the shared photo row now has both copies, so a row that stands for a photo with no copy says so for both.
- coverage: the same row, with the same expected 409.
- reviewer: qse

TEST-CHANGE: `packages/services/recipe-service/tests/e2e/collections/memberSummaries.e2e.test.ts` blob=e60c982cb52e958fa8a1778254f24951949f230b

- kind: assertionEdit
- reason: a cover is a small copy; a photo with no copy gives no cover.
- coverage: this file: the same counts, order and cap, and one row for a photo with no copy.
- reviewer: qse

TEST-CHANGE: `packages/services/recipe-service/tests/e2e/recipes/softDelete.e2e.test.ts` blob=208af30c0f6c851970b6c832a191f6412b5f6992

- kind: assertionEdit
- reason: the answer names the large copy, so the upload name is read from the row.
- coverage: this test, which now checks that both the upload and the large copy are kept.
- reviewer: qse

TEST-CHANGE: `packages/services/recipe-service/tests/e2e/contract/photosContract.e2e.test.ts` blob=f36832118d3541c6b1f77dea4532c474e70b5a48

- kind: assertionEdit
- reason: the answer names the large copy and its content type.
- coverage: this file.
- reviewer: qse
