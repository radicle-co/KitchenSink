# Test change: a failure that also fails on main is never device evidence (901-A1-3)

TEST-CHANGE: `packages/tools/e2ePlan/__tests__/runLedger.test.ts`

- kind: assertionEdit
- reason: Owner ruling 2026-12-14, "Always fix in the PR". A failed flow that pairs with the same failure at the merge
  base used to give `evidenceVerdict` the answer `yes`. It now gives `no`. Two tests changed. The test "pairs a failure
  with the same flow, step and error text in a base run at the same merge base" asserted `yes` for a paired run, and
  now asserts `no`. The test "is no when only some failures pair" asserted `yes` when every failure paired, and now
  asserts `no` for both cases. It is renamed "is no whether some or all failures pair". The pairing assertions stay,
  because pairing is still a fact for the report. The verdict no longer takes base runs, so the tests that passed
  `baseRuns` to the verdict pass the plain context.
- coverage: the same test file. A verdict that still counts a paired failure as evidence fails both changed tests.
  The red run was recorded before the change in `reviews/901-A1-3.md`.
- reviewer: qse
