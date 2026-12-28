# Test change: the device door runs at other phone sizes (CL-PHONESIZE)

The blueprint (`CLPHONESIZE-staff.md`, Revisions 1 and 2) adds device classes. Each entry below is an existing assertion
or fixture that the new behaviour changes. No assertion was removed or made weaker.

TEST-CHANGE: `packages/tools/local-sandbox/src/maestroLanes/__tests__/macAndroidHost.test.ts`

- kind: assertionEdit
- reason: One `reap` call now names every lane AVD, because a reap removes each pid file it reads. The row expects the
  whole new command line, the shared AVD first.
- coverage: the same test, and `androidLaneHost.test.ts`, "kills an emulator of every name one call lists".
- reviewer: qse

TEST-CHANGE: `packages/tools/local-sandbox/src/maestroLanes/__tests__/iosLane.test.ts`

- kind: assertionEdit
- reason: `iphone-se` is a new iOS class, so the exact class list and the test's title grew.
- coverage: the same test; the list is still compared whole and in order.
- reviewer: qse

TEST-CHANGE: `packages/tools/local-sandbox/src/maestroLanes/__tests__/laneWiring.test.ts`

- kind: assertionEdit
- reason: The request handed to the lane run now carries each platform's device class, so the exact expected object and
  every input gained the two fields.
- coverage: the same tests, and "carries the device classes the command line named".
- reviewer: qse

TEST-CHANGE: `packages/tools/local-sandbox/src/maestroLanes/__tests__/lanePlanning.test.ts`

- kind: assertionEdit
- reason: The parsed arguments now carry `androidDevice`, so the exact expected object gained it. The rows that parse
  a new size also name a flow (`--flows home`), because a new size with no named flow is refused.
- coverage: the same test.
- reviewer: qse

TEST-CHANGE: `packages/tools/local-sandbox/bin/__tests__/localSettings.test.ts`

- kind: assertionEdit
- reason: The settings print the sized AVD rows. The guard against copied literals splits a screen row into its three
  values, as it already splits the lane AVD's hardware; a whole-row literal would guard nothing.
- coverage: "the lane TypeScript holds none of the facts".
- reviewer: qse

TEST-CHANGE: `packages/tools/local-sandbox/src/maestroLanes/__tests__/laneRun.test.ts`

- kind: assertionEdit
- reason: A lane run request now requires both device classes. One local wrapper supplies the default ones to every case
  that names none, and the builder case passes them itself. No expected value changed.
- coverage: `tests/laneRunDeviceClass.integration.test.ts` holds the other classes.
- reviewer: qse

TEST-CHANGE: `packages/tools/local-sandbox/src/maestroLanes/__tests__/androidAdapter.test.ts`

- kind: assertionEdit
- reason: The adapter takes its class, its AVD and a log, and reads the screen back after boot, so the rigs supply them
  and answer `wm size` and `wm density`. No expected value changed.
- coverage: `androidAdapterHost.test.ts`, "the readback of a booted emulator".
- reviewer: qse

TEST-CHANGE: `packages/tools/local-sandbox/src/maestroLanes/__tests__/androidAdapterHost.test.ts`

- kind: assertionEdit
- reason: The adapter takes its class, its AVD and a log, and reads the screen back after boot, so the rigs supply them
  and answer `wm size` and `wm density`. No expected value changed.
- coverage: `androidAdapterHost.test.ts`, "the readback of a booted emulator".
- reviewer: qse

TEST-CHANGE: `packages/tools/local-sandbox/tests/laneRunLocale.integration.test.ts`

- kind: assertionEdit
- reason: The shared request literal gained the two required device classes, at their defaults. No assertion changed.
- coverage: the same tests.
- reviewer: qse

TEST-CHANGE: `packages/tools/local-sandbox/tests/laneRunTextSize.integration.test.ts`

- kind: assertionEdit
- reason: The shared request literal gained the two required device classes, at their defaults. No assertion changed.
- coverage: the same tests.
- reviewer: qse

TEST-CHANGE: `packages/tools/local-sandbox/src/maestroLanes/__fixtures__/macAndroidHostRig.ts`

- kind: fixtureEdit
- reason: The Mac Android host takes the AVD it runs and the settings list the sized AVDs, so the rig supplies both. Its
  one removed line is the fixed default it now takes as an option. No expected value changed.
- coverage: `macAndroidHost.test.ts`, "at a sized class".
- reviewer: qse

TEST-CHANGE: `packages/tools/local-sandbox/src/maestroLanes/__tests__/runKind.test.ts`

- kind: assertionEdit
- reason: `runKindOf` requires both device classes, so the call supplies the defaults under each row's own values. Rows
  were added for each other class. No expected value changed.
- coverage: the same table.
- reviewer: qse
