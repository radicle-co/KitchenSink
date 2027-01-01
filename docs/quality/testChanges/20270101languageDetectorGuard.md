# Test change: two guards share one import predicate

TEST-CHANGE: `packages/tools/repoGuards/__tests__/plannedTransitionsImporters.test.ts` blob=7cf940329f3cf6bc4dbfc0666ba5823c82e96125

- kind: assertionEdit
- reason: the predicate that finds an import of one module moved to the shared scanner, as a second guard needs it. The inputs and the expected values are the same; only the call changes.
- coverage: this file, and the new `languageDetectorImporters.test.ts`, which uses the same predicate.
- reviewer: qse
