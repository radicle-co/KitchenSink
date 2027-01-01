# Test change: the tests take the End copy from `endSession` (0006-U2a)

TEST-CHANGE: `packages/apps/commise/features/recipes/src/session/kept/__tests__/keptCommands.test.ts` blob=dca9f2547b1e59714eb71fb49681285ab9e9072a

- kind: assertionEdit
- reason: `snapshotForEnd` is no longer exported, because the reducer makes the copy and answers it as
  `outcome.ended`. The row about `snapshotForEnd` is now a row about `endSession`. The other rows that used the function
  take their copy from a real `endSession`. Their titles, documents and expected values are the same.
- coverage: the same file. The new row also holds another recipe's timer. If the copy takes every timer, this row is red.
  An End without a cooking entry is `unchanged`.
- reviewer: qse

TEST-CHANGE: `packages/apps/commise/features/recipes/src/session/kept/__tests__/keptTimerCommands.test.ts` blob=8052ceee5748c963c6349818e6250399f82b285c

- kind: assertionEdit
- reason: Same cause. The helper that built the copy with `snapshotForEnd` takes it from `endSession`, and throws when
  there is none. No row or expected value changed.
- coverage: the same file, and the Undo rows of `describeEndSession.tsx`. If the copy is taken before the write, these rows
  are red.
- reviewer: qse
