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
