# Test change: a saved photo has two copies, and a failed upload leaves no file

TEST-CHANGE: `packages/services/recipe-service/src/photos/__tests__/photoThumbnail.test.ts`

- kind: delete
- reason: one function now makes both copies of a photo, and the single-copy function is removed.
- coverage: photoCopies.test.ts: the size bounds and the aspect, no enlarging, a JPEG whatever the source is, no hidden data, and a file that is no picture.
- reviewer: qse

TEST-CHANGE: `packages/services/recipe-service/src/photos/__tests__/photos.service.test.ts`

- kind: assertionEdit
- reason: the last step reads the file once, stores two copies, ends at a deadline, and removes the files of a try that fails. A delete clears from the network exactly the files that it removed.
- coverage: this file, one row for each answer of the last step, for the deadline, for the one picture at a time and for each failed removal.
- reviewer: qse

TEST-CHANGE: `packages/services/recipe-service/src/photos/dal/__tests__/photos.dal.test.ts`

- kind: assertionEdit
- reason: a row is saved with both copy names, so a repeat of a save writes nothing. The save and the removal share the recipe lock.
- coverage: this file: the repeat, the cap, the lock limits, a missing file, a late save, and both arms of the removal.
- reviewer: qse

TEST-CHANGE: `packages/services/recipe-service/src/database/__tests__/schema.test.ts`

- kind: assertionEdit
- reason: the photo table has a column for the large copy.
- coverage: this test, still an equality over the whole column list.
- reviewer: qse

TEST-CHANGE: `packages/services/recipe-service/tests/e2e/photos/uniqueS3Key.e2e.test.ts`

- kind: assertionEdit
- reason: a row is saved with both copy names in one write, so a later call adds nothing to it.
- coverage: this file: a repeat returns the same row, also at the cap, against the real database.
- reviewer: qse

TEST-CHANGE: `packages/services/recipe-service/tests/e2e/photos/delete.e2e.test.ts`

- kind: assertionEdit
- reason: the upload itself writes all three files, so the test no longer puts one there by hand.
- coverage: this test. It checks that all three files exist before the delete and are gone after it.
- reviewer: qse

TEST-CHANGE: `packages/tools/repoGuards/__tests__/integrationSubjectRole.test.ts`

- kind: specialCase
- reason: the new column suite provisions its own scratch database to apply two migrations over.
- coverage: this test, still an equality over the whole list of suites that use the stand-in master.
- reviewer: qse
