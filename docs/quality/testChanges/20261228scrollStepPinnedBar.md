# Test change: the shared scroll step clears the editor's pinned action bar (#407)

TEST-CHANGE: `packages/tools/repoGuards/__tests__/maestroSharedScrollStep.test.ts` blob=2678656128d1a1d4f4e69c03fd696db645056904

- kind: assertionEdit
- reason: The step gained a fourth swipe, which lifts a target clear of the editor's pinned action bar on iOS. The row
  that counts the step's swipes now expects four, not three. The new swipe also joined the rows that remove a settle
  call and expect a problem. No other assertion changed, and the two rows about the pinned bar are new.
- coverage: the same file. The red run is the new guard against the step before its change: four rows failed, which are
  the count, the settle mutant of the new swipe, the whole pinned-bar block, and its place before the header block.
- reviewer: qse
