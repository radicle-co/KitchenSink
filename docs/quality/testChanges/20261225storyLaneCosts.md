# Test change: the story lane cost rows (901-A1-3)

TEST-CHANGE: `packages/tools/e2ePlan/__tests__/laneCosts.test.ts`

- kind: assertionEdit
- reason: The door's room check books room for one lane, and the story tier needs its own rows. The expected table in
  `laneCosts.test.ts` gains the two story rows. It also gains one test that the story rows equal the device rows until
  the tier is measured. No existing expectation changed.
- coverage: the same test file. A story row that differs from its device row, or a row that is missing, fails it.
- reviewer: qse
