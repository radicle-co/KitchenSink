# Test change: an answer shows a copy of a photo, or no photo

TEST-CHANGE: `packages/services/recipe-service/src/photos/__tests__/photoView.test.ts` blob=eae4c7d867c9dc913d1f41ec2cf28ed94ae758c5

- kind: assertionEdit
- reason: a photo shows its large copy, else its small one. A row with neither is in no list and is no cover.
- coverage: this file, one row for each case of the gallery and of the cover. Red with the upload as a fallback, the small copy first, or the first row as the cover. The expected place is written as a number.
- reviewer: qse

TEST-CHANGE: `packages/services/recipe-service/src/recipes/__tests__/recipes.service.test.ts` blob=46f80c3ad7efd2e40caadbe4e3daf420bbe6af5e

- kind: assertionEdit
- reason: the recipe read shows the large copy in the gallery, and its cover is the small copy of the first photo that has one.
- coverage: the cover rows of this file. Red with the upload as a fallback, the small copy first, or the first row as the cover.
- reviewer: qse

TEST-CHANGE: `packages/services/recipe-service/src/photos/__tests__/photos.service.test.ts` blob=b9593c773a885c7e25ffae03e7f71e7e0688b06f

- kind: assertionEdit
- reason: the answer of the last step names the large copy, and a JPEG. Rows that stand for a photo with no copy now say so for both names.
- coverage: this file. Red with the upload as a fallback, or the small copy first. The answer of the last step gives the place that the list gives, written as a number. The double of the database now holds the row that it gave. The new rows were red before the change.
- reviewer: qse

TEST-CHANGE: `packages/services/recipe-service/src/collections/dal/__tests__/collections.memberSummaries.test.ts` blob=fa382e1f968790e9de018f60adc4efa203187191

- kind: assertionEdit
- reason: the shared cover rule selects the small copy of the first photo that has one, and no other file.
- coverage: this test, on the SQL that runs. Red with a cover that falls back to the upload.
- reviewer: qse

TEST-CHANGE: `packages/services/recipe-service/tests/e2e/photos/reorder.e2e.test.ts` blob=6bc86cacc580d2d23f4919135c88a4caffbce264

- kind: assertionEdit
- reason: a reorder names the photos that are shown. The seeded rows now have a small copy, so they are shown.
- coverage: this file: the three rows as before, and one with a photo that has no copy between two shown ones. Red with a reorder that compares with every row.
- reviewer: qse

TEST-CHANGE: `packages/services/recipe-service/src/account/__tests__/export.mappers.test.ts` blob=b2c584a22fde7fb81317e0f96fc82d20a7dbb3c1

- kind: assertionEdit
- reason: the export gives the private address of each upload, with its end, and the lasting address of each copy.
- coverage: the mapPhoto rows of this file. Red with a lasting address of the upload in its place.
- reviewer: qse

TEST-CHANGE: `packages/services/recipe-service/src/account/__tests__/export.service.test.ts` blob=5ac396089396674d908745f60326a20f0b951478

- kind: assertionEdit
- reason: the service signs one private address for each photo.
- coverage: this file. Red with a lasting address of the upload in its place.
- reviewer: qse

TEST-CHANGE: `packages/services/recipe-service/src/account/__tests__/account.schema.test.ts` blob=d1d3be60066b5b82ac83250b000e99c4889e1d8e

- kind: assertionEdit
- reason: the export service takes the signer of those addresses, so this file gives it one more constructor argument.
- coverage: this file, unchanged in what it asserts. Red with an export that leaves out the end of the private address.
- reviewer: qse

TEST-CHANGE: `packages/services/recipe-service/tests/e2e/account/accountExport.e2e.test.ts` blob=4a5b6ee88e9fddf7e974febbb02b85d9053ec839

- kind: assertionEdit
- reason: the address of the upload is the private one.
- coverage: this test, and photoShow.e2e.test.ts, which opens that address. Red with the address of another file in its place.
- reviewer: qse

TEST-CHANGE: `packages/services/recipe-service/tests/e2e/photos/upload.e2e.test.ts` blob=56aa4da63884e8e320e41b89635f09ea388b4938

- kind: assertionEdit
- reason: the answer names the large copy and its content type. The detected type of the upload is read from the row.
- coverage: this file. The row that expects no photo now matches the name of the upload and of each copy. Red with the small copy first.
- reviewer: qse

TEST-CHANGE: `packages/services/recipe-service/tests/e2e/photos/delete.e2e.test.ts` blob=d2c11ca4c7fc8941ff296d446a567cd365903b06

- kind: assertionEdit
- reason: the three names are worked out from the upload name, because the answer now names a copy.
- coverage: this file, with the same checks on all three files. Red with a delete that leaves the large copy.
- reviewer: qse

TEST-CHANGE: `packages/services/recipe-service/__tests__/integration/photos/photoConfirm.integration.test.ts` blob=31209a7b8b87814311d757704c9e54ad2fc0351f

- kind: assertionEdit
- reason: the shared photo row now has both copies, so a row that stands for a photo with no copy says so for both.
- coverage: the same row, with the same expected 409. Red with a last step that answers a photo with no copy. One new row reads the place from the answer.
- reviewer: qse

TEST-CHANGE: `packages/services/recipe-service/tests/e2e/collections/memberSummaries.e2e.test.ts` blob=a70b23bef3bac033b5284509e7a6190479fda4ff

- kind: assertionEdit
- reason: a cover is a small copy. A photo with no copy gives no cover.
- coverage: this file: the same counts, order and cap, and one row for a photo with no copy. Red with a cover that falls back to the upload.
- reviewer: qse

TEST-CHANGE: `packages/services/recipe-service/tests/e2e/recipes/softDelete.e2e.test.ts` blob=9b5a1ae0f6cb99b81ccb797353a19bf586488dcd

- kind: assertionEdit
- reason: the answer names the large copy, so the upload name is read from the row.
- coverage: this test, which now checks that both the upload and the large copy are kept. Red with the small copy first.
- reviewer: qse

TEST-CHANGE: `packages/services/recipe-service/tests/e2e/contract/photosContract.e2e.test.ts` blob=f36832118d3541c6b1f77dea4532c474e70b5a48

- kind: assertionEdit
- reason: the answer names the large copy and its content type.
- coverage: this file. Red with the small copy first.
- reviewer: qse

TEST-CHANGE: `packages/apps/commise/features/recipes/src/detail/__tests__/PhotoCarousel.native.test.tsx` blob=0b97d8bbaf42be8bf1db5f348cc916573ca4192a

- kind: assertionEdit
- reason: the helper that lays the strip out moved to a fixture, which the detail view test uses too.
- coverage: this file, with the same assertions. Red with a strip that draws only the first slide.
- reviewer: qse

TEST-CHANGE: `packages/apps/commise/features/recipes/src/detail/__tests__/RecipeDetailView.native.test.tsx` blob=b1a7c2977bb95d53c791d1e25799b9bb32b3cbbe

- kind: assertionEdit
- reason: the cover row lays the strip out and reads the first slide, so a swapped address fails it.
- coverage: the same row, which also expects no small copy on the screen. The fake timers go back after each row. Red with the small copy given to the strip.
- reviewer: qse

TEST-CHANGE: `packages/apps/commise/web/src/components/recipes/__tests__/RecipePhotoUploaderContainer.test.tsx` blob=3ed070f37e797c6ff6be16a5319496e0fad4fde2

- kind: assertionEdit
- reason: the double of the last step can fail a call that a test queues.
- coverage: this file, with two rows for a failed last step. The Retry row expects a second call. Red with a Retry that does nothing.
- reviewer: qse

TEST-CHANGE: `packages/services/recipe-service/src/photos/dal/__tests__/photos.dal.test.ts` blob=c563f386aa06a56914b57171f088f1e0bc4a7a43

- kind: assertionEdit
- reason: one helper reads the statements of any call, and the order of a read now ends with the id.
- coverage: this file. Red with a read whose order does not end with the id.
- reviewer: qse
