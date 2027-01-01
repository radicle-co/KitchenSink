# Test change: one database rule says why a recipe cannot stay public

TEST-CHANGE: `packages/services/recipe-workers/src/handlers/__tests__/accountErasureWorker.test.ts` blob=db3bea2700c0ad8cc6f805f538e262ff04a2b0e1

- kind: delete
- reason: the donate step asks one database function in place of four terms. Three of the four rows on the text of those terms are deleted. The fourth holds the exact statement and its parameters.
- coverage: `packages/services/recipe-workers/tests/e2e/erasure/heldErasure.e2e.test.ts`, the table of kinds, on a real database. Red with the order of the rule changed and with each of its lines left out.
- reviewer: qse

TEST-CHANGE: `packages/services/recipe-workers/tests/e2e/erasure/heldErasure.e2e.test.ts` blob=cd0bc1d30d6027069d8ef48591032aed29453a53

- kind: fixtureEdit
- reason: the seed takes a status, a statement and a pasted date. The earlier rows keep the values they had.
- coverage: this file. No earlier assertion changes.
- reviewer: qse

TEST-CHANGE: `packages/services/recipe-workers/tests/e2e/erasure/privateFoodErasure.e2e.test.ts` blob=805ce040ee7d2b88c59b70e486bc8d78c1002ebc

- kind: fixtureEdit
- reason: the insert of a binding moved to `insertPrivateFoodBinding.ts`, because two files use it.
- coverage: this file. No assertion changes.
- reviewer: qse

TEST-CHANGE: `packages/shared/recipe-core/src/__tests__/recipeStateHiddenReason.test.ts` blob=f419474dffb29656c08b69757d037e6f532e93c9

- kind: fixtureEdit
- reason: the list item moved to the top of the file, because two groups of rows use it.
- coverage: this file. No assertion changes.
- reviewer: qse

TEST-CHANGE: `packages/services/recipe-service/__tests__/integration/recipes/hiddenReason.integration.test.ts` blob=c6093884d6628e6577f7e3c2cddef8efabd7c088

- kind: fixtureEdit
- reason: one planted recipe has the new word.
- coverage: this file. No earlier assertion changes.
- reviewer: qse

TEST-CHANGE: `packages/services/recipe-workers/__tests__/integration/accountErasureHeld.integration.test.ts` blob=ee355b910a62d07e33ca9eea0cdc14a33b67ad15

- kind: assertionEdit
- reason: the donate step asks `recipe_not_keepable_reason` in place of the read rule's function. The row expects that call on the donate step and the read rule's function on the delete, both with the bound keys.
- coverage: this file, and `packages/services/recipe-workers/tests/e2e/erasure/heldErasure.e2e.test.ts` on a real database.
- reviewer: qse

TEST-CHANGE: `packages/services/recipe-service/__tests__/integration/publicVersion/answersOfToday.integration.test.ts` blob=eba23031e90eb6ee2de92c3661d22f2d4cfd730a

- kind: assertionEdit
- reason: a bulk create names its channel, so the expected call has `bulk` as its third argument.
- coverage: this file, stricter than before.
- reviewer: qse
