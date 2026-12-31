# Test change: a declared name records that it is a whole line

TEST-CHANGE: `packages/services/recipe-service/src/database/__tests__/foodLookupArm.test.ts` blob=1d5d850041d0872f8631eb8f645da0729f119314

- kind: assertionEdit
- reason: the strict expected arm gains `isWholeLine`.
- coverage: the same expectation, now stricter by the one new field.
- reviewer: qse

TEST-CHANGE: `packages/services/recipe-service/src/ingredients/domain/__tests__/failureOutcome.test.ts` blob=36d69f14bd05270f5ddb2cc3332b727a7d74ad43

- kind: assertionEdit
- reason: the strict expected declaration gains `isWholeLine`.
- coverage: the same expectation, now stricter by the one new field.
- reviewer: qse
