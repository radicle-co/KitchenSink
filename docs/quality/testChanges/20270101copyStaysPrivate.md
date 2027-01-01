# Test change: a copy of a public version stays private (003B-P8a)

TEST-CHANGE: `packages/services/recipe-workers/src/handlers/__tests__/accountErasureWorker.test.ts`

TEST-CHANGE: `packages/services/recipe-service/src/common/__tests__/apiError.schema.test.ts`

- kind: assertionEdit
- reason: The erasure's publish statement now skips a recipe with a source record, so the exact SQL text the worker test
  pins gains that one condition. `INVALID_VISIBILITY` gains the reason `REFUSAL_PUBLIC_VERSION_COPY`, so the published list
  the schema test pins gains that one member. Neither test lost an assertion.
- coverage: The three donation tests in the worker suite failed on the new text before the condition was written.
  `packages/services/recipe-service/__tests__/integration/recipes/copyGuard.integration.test.ts` proves the reason is the
  one each door answers.
- reviewer: qse
