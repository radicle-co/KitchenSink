# Test change: a named-flows run refuses a widened selection (901-A1a)

TEST-CHANGE: `packages/tools/local-sandbox/src/maestroLanes/__tests__/laneRun.test.ts`

- kind: assertionEdit
- reason: The test "gives each lane its own shard, device, port, manifest, selector and the local contract" names two flows
  (`a`, `b`) but its default fake runner answered four (`a`, `b`, `c`, `d`). That is the widened answer a named-flows run now
  refuses. The fake for this one test now answers `a` and `b`. No assertion in the test changed, and none of them reads
  the flows a lane ran.
- coverage: `laneRun.test.ts`, describe "a named-flows run never starts lanes on more flows than it was asked (A1-4)",
  and `lanePlanning.test.ts`, describe "flowsBeyondNamed". The checks failed first when the guard was removed, when
  spine flows counted as extras, when it ran only for the impact selector, and when it ran after the pack.
- reviewer: qse
