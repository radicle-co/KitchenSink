# Test change: a stated copy takes its statement row, and a granted recipe is readable

TEST-CHANGE: `packages/services/recipe-service/tests/e2e/database/recipeProvenanceHardening.e2e.test.ts` blob=bdfbf09648e545928de179f734697b3614129f81

- kind: assertionEdit
- reason: a clone that states "from another person" now takes one statement row, which the old row said it did not.
- coverage: this file, stricter than before. The row also fixes whose statement the clone takes.
- reviewer: qse

TEST-CHANGE: `packages/services/recipe-service/tests/e2e/recipes/hiddenReason.e2e.test.ts` blob=4e3e9ab0d7eb29b34e82ed5504b37473efaa5ec7

- kind: assertionEdit
- reason: a granted recipe is readable, so a stranger's search now finds it beside the clean one. Each case seeds ids of its own, because an act outlives its recipe.
- coverage: this file, stricter than before, with rows for a granted and a withdrawn recipe on each surface.
- reviewer: qse

TEST-CHANGE: `packages/tools/repoGuards/__tests__/erasureSweepCoverage.test.ts` blob=c1287776744c56df50cc2c3a23c59d9dd7980ec8

- kind: assertionEdit
- reason: the actor column of the append-only records is an owner column now, so the pinned table count rises.
- coverage: this file, stricter than before.
- reviewer: qse

TEST-CHANGE: `packages/tools/repoGuards/__tests__/testResetSweepCoverage.test.ts` blob=cf40e5bd98c510bf346fa0b058ac57e7c475f5fa

- kind: assertionEdit
- reason: the pinned table count rises with the actor column, and a new row holds the reset to a relabel of the confirmation acts.
- coverage: this file, stricter than before.
- reviewer: qse

TEST-CHANGE: `packages/tools/repoGuards/__tests__/heldFromReadersKeepsFromPerson.test.ts` blob=a6f972d505c8f642bbd8a693e15b78d074ff36b1

- kind: assertionEdit
- reason: the held rule reaches the from-person check through a wrapper, so the fixture that counts the wrapper supplies its file.
- coverage: this file, stricter than before.
- reviewer: qse
