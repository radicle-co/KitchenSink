# Test change: a public version's stored origin can be read

TEST-CHANGE: `packages/shared/recipe-core/src/recipeState/__tests__/originCodec.test.ts` blob=c24dfef41ed520153215be09d7bd374cc0d4b48d

- kind: assertionEdit
- reason: the codec now reads `commiseWritten` as a recipe with no stated source. The row expects the whole answer.
- coverage: this file. Red before the codec maps the word. An unknown word still throws.
- reviewer: qse

TEST-CHANGE: `packages/services/recipe-service/src/recipes/mappers/__tests__/recipeRowToDomain.test.ts` blob=256a218ae80b08ceb1841aaeff7e1e88ec897a15

- kind: assertionEdit
- reason: the refused row is now two rows: `commiseWritten` maps, an unknown word throws.
- coverage: this file.
- reviewer: qse

TEST-CHANGE: `packages/services/recipe-service/src/recipes/dal/__tests__/sourceHoldClears.dal.test.ts` blob=5e764b5df03281709dfe546115a965df86fb7ed0

- kind: fixtureEdit
- reason: `commiseWritten` is no longer an unreadable word, so the planted word is one no release knows. The assertion is the same.
- coverage: this file.
- reviewer: qse
