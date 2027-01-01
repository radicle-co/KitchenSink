# Test change: the draft store does not write the same draft twice

TEST-CHANGE: `packages/apps/commise/features/recipes/src/editor/__tests__/draftStore.test.ts` blob=9e55c9cec8cc9703bda9439cd479693f66cafdab

- kind: assertionEdit
- reason: a save that differs only in `savedAt` is no longer written, so the second save of "a save never lowers the version" now changes the title.
- coverage: this file. Both old assertions stay and the title is asserted too. The old test was red on the new store, and the new one is red without `higherVersion`.
- reviewer: qse
