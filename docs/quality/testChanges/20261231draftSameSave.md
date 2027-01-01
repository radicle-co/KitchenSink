# Test change: the draft store does not write the same draft twice

TEST-CHANGE: `packages/apps/commise/features/recipes/src/editor/__tests__/draftStore.test.ts` blob=0ecf42dcac3e9cc87f525a442c21c6cfe2b55073

- kind: assertionEdit
- reason: a save that differs only in `savedAt` is no longer written, so the second save of "a save never lowers the version" now changes the title.
- coverage: this file. Both old assertions stay and the title is asserted too. The old test was red on the new store, and the new one is red without `higherVersion`.
- reviewer: qse
