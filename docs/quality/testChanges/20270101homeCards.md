# Test change: the Home cards (0006-U2b and U3)

TEST-CHANGE: `packages/apps/commise/features/cooking/src/home/__tests__/homeTimerLine.test.ts` blob=be8e843d91299ac2862a8802b1f00cb04a59d067

- kind: assertionEdit
- reason: The timer line of a Home card now carries the share of the timer's length that is left (plan 0006-r2, D2). The
  one row that compares a whole `left` line gains `fraction`. No other expected value changes.
- coverage: the same file, with new rows for the share: running and paused, after "+ 5 min", between two changes of the
  minute, and a clock that went back.
- reviewer: qse
