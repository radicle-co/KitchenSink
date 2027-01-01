# Test change: a script may import the language detector

TEST-CHANGE: `packages/tools/repoGuards/__tests__/languageDetectorImporters.test.ts` blob=0bb1cf4b83d8b76766353cb8fd99cca53b3d1229

- kind: assertionEdit
- reason: the model test's judge calls the one writing call, which now needs the detector. It is a script, in no bundle.
- coverage: the exact list of importers outside tests; any other file still fails the row.
- reviewer: qse
