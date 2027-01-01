# Test change: a recipe address can carry a public id

The in-app read turns the id in the address into the recipe's row id before it reads.

TEST-CHANGE: `packages/services/recipe-service/src/recipes/__tests__/recipes.controller.test.ts` blob=d3f93601706c9fa573cd6a09c563272fa14d6abd

- kind: assertionEdit
- reason: The handler now passes the row id that the address names, and the address itself for the "not found" answer.
- coverage: The same case asserts both values, with an address that differs from the row id. A new case asserts that an unknown address reads, counts and records nothing.
- reviewer: qse

TEST-CHANGE: `packages/services/recipe-service/src/recipes/__tests__/privateSlots.controller.test.ts` blob=6901009257b320ce7eb3e34f96f571fc26c2d031

- kind: fixtureEdit
- reason: The controller takes one more constructor argument.
- coverage: Unchanged. No case of this file calls the new dependency.
- reviewer: qse

TEST-CHANGE: `packages/services/recipe-service/src/recipes/__tests__/recipeNutritionBatch.controller.test.ts` blob=4825fdbcd22ac669b22b92a9f6988a6487ae997f

- kind: fixtureEdit
- reason: The controller takes one more constructor argument.
- coverage: Unchanged. No case of this file calls the new dependency.
- reviewer: qse

TEST-CHANGE: `packages/tools/repoGuards/__tests__/integrationSubjectRole.test.ts` blob=7ac9238630115c5f0d55aa84fefa11cf1065e592

- kind: specialCase
- reason: the exact list of files that may use the stand-in master role has two more files: `tests/support/scratchDatabase.ts`, which makes the scratch database of a suite that migrates it itself, and `publicIds.e2e.test.ts`, which reads another role's lock waits through that database's master. The surface now names `createScratchDatabase`, so a suite that takes it must be listed.
- coverage: this file. The list is exact, so a file that is not named still fails.
- reviewer: qse
