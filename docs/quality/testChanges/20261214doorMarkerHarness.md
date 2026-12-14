# Test change: the lifecycle tests stand in for the door (901-A1-2 and 901-A1-3)

TEST-CHANGE: `packages/tools/repoGuards/tests/maestroDriverLifecycle.integration.test.ts`

TEST-CHANGE: `packages/tools/repoGuards/tests/maestroIosDriverLifecycle.integration.test.ts`

TEST-CHANGE: `packages/tools/e2ePlan/__tests__/laneCosts.test.ts`

TEST-CHANGE: `packages/tools/repoGuards/__tests__/maestroDeviceLocale.test.ts`

- kind: assertionEdit
- reason: The runner `runMaestroFlows.sh` now refuses to start a device run unless the door or CI started it. The two
  lifecycle tests run the real script against fake `maestro` and `adb` binaries. Each now sets `MAESTRO_DOOR_RUN=1`, as
  the door does. No assertion in either test changed. The `laneCosts.test.ts` file gains the two story rows in its
  expected table. It also gains one test that the story rows equal the device rows until the tier is measured. No
  existing expectation changed.
  The `maestroDeviceLocale.test.ts` file finds the lines that start a maestro test command. Every call now goes through
  `maestro_test_flow`, so it looks for call lines of that name. Its two checks stay as they were: the fixture arguments
  load before the first call, and every call expands them.
- coverage: `packages/tools/repoGuards/tests/maestroDoorMarker.integration.test.ts` proves the refusal. Without the
  marker and outside CI, the runner starts nothing. When the check was removed from the single `maestro test` call site,
  that test failed first. The lifecycle tests keep proving the driver lifecycle.
- reviewer: qse
