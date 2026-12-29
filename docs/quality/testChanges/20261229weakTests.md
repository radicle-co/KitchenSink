# Test change: three tests give a true answer again (#772 and two LOCAL e2e tests)

TEST-CHANGE: `packages/tools/local-sandbox/src/maestroLanes/__tests__/textSizeScan.test.ts` blob=13b4f3336e2b7ca3ad16d32d0ac71eef712ac3b6

- kind: specialCase
- reason: the three scans of this file share one parse of each file, and each scan skips a file that holds none of its own words.
- coverage: this file. Each searched word has a made-up line that goes through the same check. Red with a planted line of each kind in a source file, and with a word taken out of the list.
- reviewer: qse

TEST-CHANGE: `packages/services/recipe-workers/tests/e2e/erasure/mediaKeyErasure.e2e.test.ts` blob=fcb7440c4324217ff3450b99393e3b052c54470f

- kind: assertionEdit
- reason: the expected error text was out of date. The row now expects the reason and the recipe.
- coverage: this file. Red with another reason, and red when nothing is refused.
- reviewer: qse

TEST-CHANGE: `packages/services/recipe-service/tests/e2e/recipes/sourceStatement.e2e.test.ts` blob=6cfa21b14e38f0380f5bc10d8b7239ee7e07cba5

- kind: assertionEdit
- reason: the comparison was out of date: each recipe has its own random media key, so that column is left out by its name, as the id is.
- coverage: this file. Red when one of the two ways stores another column differently.
- reviewer: qse
