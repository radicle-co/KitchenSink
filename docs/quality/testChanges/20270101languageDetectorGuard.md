# Test change: two guards share one import predicate

TEST-CHANGE: `packages/tools/repoGuards/__tests__/plannedTransitionsImporters.test.ts` blob=7cf940329f3cf6bc4dbfc0666ba5823c82e96125

- kind: assertionEdit
- reason: the predicate that finds an import of one module moved to the shared scanner, as a second guard needs it. The inputs and the expected values are the same; only the call changes.
- coverage: this file, and the new `languageDetectorImporters.test.ts`, which uses the same predicate.
- reviewer: qse

## A bulk create names its channel

TEST-CHANGE: `packages/services/recipe-service/__tests__/integration/publicVersion/answersOfToday.integration.test.ts` blob=eba23031e90eb6ee2de92c3661d22f2d4cfd730a

- kind: assertionEdit
- reason: a bulk create names its channel, so the expected call has `bulk` as its third argument.
- coverage: this file, stricter than before.
- reviewer: qse

## The dependency list of recipe-core

TEST-CHANGE: `packages/services/recipe-service/contract/__tests__/contract.test.ts` blob=5fe3d19ae52f9e2f18520dc1f962dd8f9d342b10

- kind: assertionEdit
- reason: `recipe-core` gains one runtime dependency, `eld` 2.1.1, for the language check. The row's rule is kept: the list is pinned, and the new entry has no dependencies of its own. The list is now sorted with `localeCompare`, which gives the same order for these names.
- coverage: this file, with one new assertion, and `languageDetectorImporters.test.ts`, which keeps the module that imports `eld` out of every app.
- reviewer: qse
