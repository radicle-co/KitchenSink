# Test change: anybody may read the data sources list (003A-DATASOURCES1)

TEST-CHANGE: `packages/services/food-service/tests/dataSourcesApi.integration.test.ts`

- kind: assertionEdit
- reason: the list needs no session any more, so the row that expected `401` without a token now expects the list.
  Each case boots its own app, because the service keeps the answer for a minute. No signed-in row changes a value.
- coverage: the error envelope of the old row moves to the `PATCH`, `PUT` and `DELETE` rows of this file, which also
  prove that the read does not run. New rows cover both spellings, the absent rate-limit headers and the kept answer.
  Planted defects: an exclusion for all methods turns the method rows red; the read without the kept answer turns the
  one-read row red.
- reviewer: qse

TEST-CHANGE: `packages/services/food-service/tests/e2e/dataSources.e2e.test.ts`

- kind: assertionEdit
- reason: as above, on the real module and a real database. Each HTTP case boots its own app. No signed-in row changes
  a value.
- coverage: the `401` for a caller with no session moves to the food search, one food and the other methods. Planted
  defects: no exclusion, the whole controller excluded, an exclusion for all methods, and the module without the kept
  answer each turn at least one row red.
- reviewer: qse

TEST-CHANGE: `packages/services/food-service/tests/e2e/foodServiceClient.e2e.test.ts`

- kind: assertionEdit
- reason: the list needs no session, so a client with no token now gets it. The service keeps the answer for a minute,
  so the read after the catalog write asks a second app on the same database. No expected value of a signed-in row
  changes.
- coverage: the typed `UnauthorizedError` proof moves to one food, a route that stays closed, in the same row.
- reviewer: qse

TEST-CHANGE: `packages/infra/global/__tests__/EdgeStack.test.ts`

- kind: assertionEdit
- reason: food shares two more exact paths, and the data sources paths have no verifier.
- coverage: the set of shared paths stays an equality. Every behavior outside the passthrough list and the public list
  still has the verifier, and the food search, one food and a path below the list are named as verified.
- reviewer: qse

TEST-CHANGE: `packages/infra/global/__tests__/prodDeploySmokeDepth.test.ts`

- kind: assertionEdit
- reason: each path the edge shares is owed a preflight, so the expected lists gain the two data sources paths.
- coverage: the same rules over two more paths.
- reviewer: qse

TEST-CHANGE: `packages/services/food-service/tests/load/dataSources.load.js`

- kind: delete
- reason: the scenario that expected `401` without a token goes, because the list is public. The remaining scenario asks
  with no token at a constant rate below the per-address cap.
- coverage: the refusals are the method rows of the integration and local e2e suites. The body check, its threshold and
  the failure-rate threshold are unchanged, so a `429` fails the run.
- reviewer: qse

TEST-CHANGE: `packages/services/food-service/contract/__tests__/contract.test.ts`

- kind: assertionEdit
- reason: the data sources list is a public operation, so the published document marks it `security: []`.
- coverage: the list of public operations stays an equality, so any other operation that loses its session fails the row.
- reviewer: qse

TEST-CHANGE: `packages/infra/global/__tests__/EdgeStack.test.ts`

- kind: assertionEdit
- reason: the two public paths take `GET`, `HEAD` and `OPTIONS` only, so the row that wanted every method on every
  behavior now leaves them out.
- coverage: a new row holds the two paths to exactly those three methods, and every other behavior still allows all.
- reviewer: qse
