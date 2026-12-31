# Test change: the shared scroll step clears the editor's pinned action bar (#407)

TEST-CHANGE: `packages/tools/repoGuards/__tests__/maestroSharedScrollStep.test.ts` blob=2678656128d1a1d4f4e69c03fd696db645056904

- kind: assertionEdit
- reason: The step gained a fourth swipe, which lifts a target clear of the editor's pinned action bar on iOS. The row
  that counts the step's swipes now expects four, not three. The new swipe also joined the rows that remove a settle
  call and expect a problem. No other assertion changed, and the two rows about the pinned bar are new.
- coverage: the same file. The red run is the new guard against the step before its change: four rows failed, which are
  the count, the settle mutant of the new swipe, the whole pinned-bar block, and its place before the header block.
- reviewer: qse

TEST-CHANGE: `packages/apps/commise/mobile/.maestro/recipes/common/jumpToSection.yaml` blob=52f301668ce5db24c5af9bf6565a9dc80fcce11c

- kind: specialCase
- reason: A tablet draws the section index open, with no "Sections. Current" bar. The phone assertion now runs only when
  the phone's index is on screen. On a tablet the step proves the jump another way: the section is selected inside
  "Recipe sections".
- coverage: the flows that jump between sections, among them `preparationGroups` and `sourceStatement`, run on iPad,
  iPhone and Android at the final head of this change, with an iPad run of the old step on `main` that fails.
- reviewer: not reviewed yet
