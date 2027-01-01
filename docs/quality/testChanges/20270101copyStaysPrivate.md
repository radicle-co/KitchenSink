# Test change: a copy of a public version stays private (003B-P8a)

TEST-CHANGE: `packages/services/recipe-service/src/common/__tests__/apiError.schema.test.ts`

TEST-CHANGE: `packages/services/recipe-service/tests/e2e/recipes/sourceStatement.e2e.test.ts`

- kind: assertionEdit
- reason: `INVALID_VISIBILITY` gains the reason `REFUSAL_PUBLIC_VERSION_COPY`, so the published list
  the schema test pins gains that one member. The row lock's facts gain `record`, so the row that pins them exactly gains that
  one member. Neither test lost an assertion.
- coverage: `packages/services/recipe-service/__tests__/integration/recipes/copyGuard.integration.test.ts` proves the reason is the
  one each door answers.
- reviewer: qse
