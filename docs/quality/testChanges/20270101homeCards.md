# Test change: the Home cards (0006-U2b and U3)

TEST-CHANGE: `packages/apps/commise/features/cooking/src/home/__tests__/homeTimerLine.test.ts` blob=be8e843d91299ac2862a8802b1f00cb04a59d067

- kind: assertionEdit
- reason: The timer line of a Home card now carries the share of the timer's length that is left (plan 0006-r2, D2). The
  one row that compares a whole `left` line gains `fraction`. No other expected value changes.
- coverage: the same file, with new rows for the share: running and paused, after "+ 5 min", between two changes of the
  minute, and a clock that went back.
- reviewer: qse

TEST-CHANGE: `packages/apps/commise/features/cooking/src/home/__tests__/homeCard.test.ts` blob=d1db7bb9cc786a7edb4830263c215a34b7bf0a33

- kind: assertionEdit
- reason: The `full` form of a Home card now carries the recipe's name, and its photo and cuisine when it has them
  (staff2, 2027-01-01). The rows that compare a whole `full` card gain the name. No other expected value changes.
- coverage: the same file, with a new row for the name, the photo and the cuisine together.
- reviewer: qse
