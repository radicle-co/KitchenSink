# Test change: ledger evidence, pairing and lane cost rows (901-A1-3)

TEST-CHANGE: `packages/tools/e2ePlan/__tests__/runLedger.test.ts`

TEST-CHANGE: `packages/tools/e2ePlan/__tests__/laneCosts.test.ts`

TEST-CHANGE: `packages/tools/local-sandbox/src/maestroLanes/__tests__/unknownFlows.test.ts`

TEST-CHANGE: `packages/tools/local-sandbox/tests/unknownFlows.integration.test.ts`

- kind: assertionEdit
- reason: Four changes. First, owner ruling 2026-12-14, "Always fix in the PR": a failed flow that pairs with the same
  failure at the merge base used to give `evidenceVerdict` the answer `yes`, and now gives `no`. The paired-run test and
  the "some failures pair" test assert `no`, and the verdict no longer takes base runs. Second, pairing no longer reads
  the failure class, because a person sets it at triage and pairing is how they learn that a failure is main's. The
  tests that a machine failure never pairs with an app failure, and that an `unknown` class never pairs, are removed.
  Rows that pair every class replace them. The two tests for a missing step or error text are one test over both fields,
  and it keeps all three directions. New rows pin that the stored error text must match exactly. Third,
  `laneCosts.test.ts` gains the two story rows of the expected table, and a test that they equal the device rows until
  the tier is measured. No existing expectation in that file changed. Fourth, two follow-ups of the unknown-flow guard:
  the refusal row expects the line written out, where it built the expected value with the function under test, and the
  bin case runs on both platforms. No expectation was loosened.
- coverage: the same test files. A changed refusal line or a guard that skips a platform fails them. A verdict that
  counts a paired failure as evidence, a class comparison put back, a trimmed or prefix compare of the error text, or a
  missing story row fails them.
- reviewer: qse
