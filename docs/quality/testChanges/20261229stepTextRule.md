# Test change: the step text table moves to recipe-core with its function

TEST-CHANGE: `packages/shared/cooking/src/__tests__/cookability.test.ts` blob=3d1aac1ebb3b238b47f2088d6200d4f3fa919e5a

- kind: delete
- reason: `hasStepText` moved from `cooking-core` to `recipe-core` (`./step-text`), so that the content digest and
  Cooking Mode count the same steps with one function. Its `describe` block left this file with it. No other block
  changed.
- coverage: `packages/shared/recipe-core/src/__tests__/stepText.test.ts` holds all seven rows unchanged, and four more
  (U+FEFF, U+00A0, U+0085, U+200B). `cookingSteps.test.ts` pins that the step walk chooses the same steps.
- reviewer: qse
