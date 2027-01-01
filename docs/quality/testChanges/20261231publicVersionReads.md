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

TEST-CHANGE: `packages/services/recipe-service/__tests__/integration/search/searchFoodFilter.integration.test.ts` blob=fbaf6a90560999693fe34718712a95d19ad9254a

- kind: fixtureEdit
- reason: the search data access answer now says how many rows it read, so the typed stand-in gains `rowCount`. The assertions are the same.
- coverage: this file.
- reviewer: qse

TEST-CHANGE: `packages/services/recipe-service/__tests__/integration/search/searchScope.integration.test.ts` blob=84d6dd972fb983c2b9765713a20b3c165f776a4a

- kind: fixtureEdit
- reason: the search data access answer now says how many rows it read, so the typed stand-in gains `rowCount`. The assertions are the same.
- coverage: this file.
- reviewer: qse

TEST-CHANGE: `packages/services/recipe-service/__tests__/integration/search/searchTimeBound.integration.test.ts` blob=3c081dafbdf61852406039a711b442e2fc54be18

- kind: fixtureEdit
- reason: the search data access answer now says how many rows it read, so the typed stand-in gains `rowCount`. The assertions are the same.
- coverage: this file.
- reviewer: qse

TEST-CHANGE: `packages/services/recipe-service/src/search/__tests__/search.service.test.ts` blob=5bfb5fc108c3e943c971b85283aacea4a8d73538

- kind: fixtureEdit
- reason: the search data access answer now says how many rows it read, so the typed stand-in gains `rowCount`. The assertions are the same.
- coverage: this file.
- reviewer: qse

TEST-CHANGE: `packages/services/recipe-service/__tests__/integration/publicVersion/answersOfToday.integration.test.ts` blob=eba23031e90eb6ee2de92c3661d22f2d4cfd730a

- kind: assertionEdit
- reason: a bulk create names its channel, so the expected call has `bulk` as its third argument.
- coverage: this file, stricter than before.
- reviewer: qse

TEST-CHANGE: `packages/shared/recipe-core/src/recipeState/__tests__/originCodec.test.ts` blob=071e1b17ebc5ba72d930cc9ecd458ec4bf2f33b6

- kind: assertionEdit
- reason: the codec decodes `commiseWritten` to its own stored row; what a reader sees moved to `readSourceOf`.
- coverage: this file and `readSource.test.ts`.
- reviewer: qse

TEST-CHANGE: `packages/services/recipe-service/src/recipes/dal/__tests__/sourceCorrections.dal.test.ts` blob=7a89984d953f5400e6526a310f2e3436860ed46a

- kind: fixtureEdit
- reason: a locked recipe now carries its stored origin. A new row records a public version by that origin.
- coverage: this file, stricter than before.
- reviewer: qse

TEST-CHANGE: `packages/services/recipe-service/src/recipes/__tests__/sourceCorrection.service.test.ts` blob=cb2433c0ed81618a5a59eeb2ede0252fb8662adb

- kind: fixtureEdit
- reason: a locked recipe now carries its stored origin. The assertions are the same.
- coverage: this file.
- reviewer: qse
