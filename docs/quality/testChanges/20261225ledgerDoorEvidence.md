# Test change: ledger evidence, pairing and lane cost rows (901-A1-3)

TEST-CHANGE: `packages/tools/e2ePlan/__tests__/runLedger.test.ts`

TEST-CHANGE: `packages/tools/e2ePlan/__tests__/laneCosts.test.ts`

TEST-CHANGE: `packages/tools/local-sandbox/src/maestroLanes/__tests__/unknownFlows.test.ts`

TEST-CHANGE: `packages/tools/local-sandbox/tests/unknownFlows.integration.test.ts`

TEST-CHANGE: `packages/tools/local-sandbox/src/maestroLanes/__tests__/readyGate.test.ts`

TEST-CHANGE: `packages/tools/local-sandbox/src/maestroLanes/__tests__/readyFacts.test.ts`

TEST-CHANGE: `packages/tools/local-sandbox/tests/maestroLanesGate.integration.test.ts`

- kind: assertionEdit
- reason: Six changes. First, owner ruling 2026-12-14, "Always fix in the PR": a failed flow that pairs with the same
  failure at the merge base used to give `evidenceVerdict` the answer `yes`, and now gives `no`. The paired-run test and
  the "some failures pair" test assert `no`, and the verdict no longer takes base runs. Second, pairing no longer reads
  the failure class, because a person sets it at triage and pairing is how they learn that a failure is main's. The
  tests that a machine failure never pairs with an app failure, and that an `unknown` class never pairs, are removed.
  Rows that pair every class replace them. The two tests for a missing step or error text are one test over both fields,
  and it keeps all three directions. New rows pin that the stored error text must match exactly. Third,
  `laneCosts.test.ts` gains the two story rows of the expected table, and a test that they equal the device rows until
  the tier is measured. No existing expectation in that file changed. Fourth, two follow-ups of the unknown-flow guard:
  the refusal row expects the line written out, where it built the expected value with the function under test, and the
  bin case runs on both platforms. Fifth, a ready verdict now carries the head, pull request number and base commit the
  gate judged, and a diagnosis verdict carries its head, so the expected verdicts name them. The facts row and the pull
  request fixtures gain the number and the base commit. No expectation was loosened.
  Sixth, the gate's bin test drops its own stub setup and uses the shared door harness, so one file fakes `gh`, `git`,
  `npx` and the shell for every bin test. Its cases and assertions are unchanged.
- coverage: the same test files. A changed refusal line or a guard that skips a platform fails them. A verdict that
  counts a paired failure as evidence, a class comparison put back, a trimmed or prefix compare of the error text, or a
  missing story row fails them. A verdict that drops or swaps one of the judged values, or a pull request number that
  may be missing, fails the ready gate tests. The verdict now returns its reason, so the ledger tests read the answer
  through one helper with the same expected values.
- red: each edit failed before its code change. The paired-failure rows answered `yes` where `no` was wanted. The
  missing-`pr` rows accepted the line. The written refusal line differed. The ready verdict had no head, number or base.
  The gate's bin test ran red on the old verdict wiring. The story rows were missing from the cost table.
- reviewer: qse

TEST-CHANGE: `packages/tools/e2ePlan/__tests__/runLedger.test.ts`

- kind: delete
- reason: Two tests asserted that the failure class stops a pair, a rule the owner ruling removed: "never pairs a machine
  failure with an app failure of the same step and text" and "never pairs a failure whose class is unknown". A third,
  "never pairs an unknown failure, on either side", proved the same rule.
- coverage: the rows that pair every class, and the test that a failure with no step or no error text never pairs, on
  either side. A class comparison put back fails the first. A missing step or text that pairs fails the second.
- reviewer: qse
