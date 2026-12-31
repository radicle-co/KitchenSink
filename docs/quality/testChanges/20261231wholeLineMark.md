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

TEST-CHANGE: `packages/services/recipe-service/src/versions/__tests__/versionLine.restorer.test.ts` blob=119eb868a39146e654347278088ac31f969a0699

- kind: assertionEdit
- reason: the expected declaration calls name the whole-line mark.
- coverage: the same expectation, now stricter by the one new field.
- reviewer: qse

TEST-CHANGE: `packages/services/recipe-service/src/versions/__tests__/restoreLinePolicy.test.ts` blob=396b190d8649f31b8024ca4d15802b3f4a4ac8ed

- kind: assertionEdit
- reason: each expected `declare` decision gains `isWholeLine`.
- coverage: the same expectation, now stricter by the one new field.
- reviewer: qse
