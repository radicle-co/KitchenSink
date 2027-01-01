# Test change: a declared name records that it is a whole line

TEST-CHANGE: `packages/services/recipe-service/src/database/__tests__/foodLookupArm.test.ts` blob=1d5d850041d0872f8631eb8f645da0729f119314

- kind: assertionEdit
- reason: the strict expected arm gains `isWholeLine`.
- coverage: the same expectation, now stricter by the one new field.
- reviewer: qse

TEST-CHANGE: `packages/services/recipe-service/src/ingredients/domain/__tests__/failureOutcome.test.ts` blob=72d8711fd008c061f73a1d0863a15fabab51ba6c

- kind: assertionEdit
- reason: the strict expected declaration gains `isWholeLine`, and the call states it.
- coverage: the same expectation, now stricter, and a new case for a failed lookup.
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

TEST-CHANGE: `packages/services/recipe-service/src/ingredients/__tests__/ingredients.controller.test.ts` blob=f6e0b545712d2a996dbdf6d01b8bc78d7db6b49d

- kind: assertionEdit
- reason: the expected declaration calls state that a typed name is not a whole line.
- coverage: the same expectations, now stricter: a mark of `true` fails them.
- reviewer: qse

TEST-CHANGE: `packages/services/recipe-service/src/database/__tests__/schema.test.ts` blob=b7316b6fd59995121d87f55b7f88a84d5acd3e78

- kind: assertionEdit
- reason: the pinned columns of `unresolved_foods` gain `is_whole_line`.
- coverage: the same expectation, now stricter by the one new column.
- reviewer: qse
