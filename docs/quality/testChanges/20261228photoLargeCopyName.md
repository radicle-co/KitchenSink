# Test change: a photo delete covers three names

TEST-CHANGE: `packages/services/recipe-service/src/photos/__tests__/photos.service.test.ts`

- kind: assertionEdit
- reason: a photo now has three names (original, small copy, large copy), so a delete removes and clears three.
- coverage: this file. Each row compares the whole list of names and paths, and still expects one clearing request. With the large name left out, the rows fail.
- reviewer: qse

TEST-CHANGE: `packages/services/recipe-service/tests/e2e/photos/delete.e2e.test.ts`

- kind: assertionEdit
- reason: the same. The test puts a large copy in the storage by hand, because nothing writes one yet.
- coverage: this test. It checks that all three files exist before the delete and are gone after it.
- reviewer: qse
