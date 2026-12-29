# Test change: one more table holds a cook's id

TEST-CHANGE: `packages/tools/repoGuards/__tests__/erasureSweepCoverage.test.ts` blob=2d10c3744b723885e135bea964d7c41db4dcaf5d

- kind: assertionEdit
- reason: the new table `public_version_jobs` holds a cook's id, so the exact number of such tables goes from 17 to 18.
- coverage: this file. It names a table that the account erasure does not empty, and the exact number shows a table that the search no longer finds.
- reviewer: qse

TEST-CHANGE: `packages/tools/repoGuards/__tests__/testResetSweepCoverage.test.ts` blob=ccf3bcf1bce8fbeb6e1040d7fe097127e977d971

- kind: assertionEdit
- reason: the same new table, counted for the reset of a test account.
- coverage: this file. It names a table that the reset does not empty.
- reviewer: qse

TEST-CHANGE: `packages/services/recipe-service/tests/e2e/import/importSchema.e2e.test.ts` blob=6668e93859e94fee414affaddac214fa379c8150

- kind: fixtureEdit
- reason: the local insert helper moves to `tests/support/insertRow.ts`, with the same statement and the same returned row. It now also throws when the insert returns no row.
- coverage: this file. No assertion, title or row changes.
- reviewer: qse
