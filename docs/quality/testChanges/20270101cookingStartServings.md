# Test change: the chosen servings win at a cooking start (0007-U2c)

TEST-CHANGE: `packages/apps/commise/features/recipes/src/session/kept/__tests__/keptCommands.test.ts` blob=1fe898f218a247f1bc9eea6f4d81259d729464e1

- kind: assertionEdit
- reason: plan 0007-r2 D5 turns the rule around. The count given to `startSession` wins over the page's count, so the row "takes the given count only when the entry has none" states a rule that ended.
- coverage: this file. The row is now three cases (nothing stored and 6 given; a page with 8 and 6 given; a page with 8 and nothing given), with new rows for no count at all and for a join with another count.
- reviewer: qse
