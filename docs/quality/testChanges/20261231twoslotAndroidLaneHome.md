# Test change: the Mac Android host runs in its own slot (TWOSLOT A1)

TEST-CHANGE: `packages/tools/local-sandbox/tests/macAndroidHost.integration.test.ts` blob=f98b420df39ff013f0780fcb7f0c4d432936c065

- kind: assertionEdit
- reason: the Mac Android host now runs in slot `android`, whose Mac lane HOME is `ksIos/lanes.s2/lane<k>`, so one expected value changes.
- coverage: this file, still an exact match. Red with slot `android` given the iOS lane HOMEs folder (`lanes`): this file, `macSession.test.ts`, `macAndroidHost.test.ts` and `macUsage.test.ts` fail. Slot `ios` keeps `ksIos/lanes/lane1`, pinned in `slotPlan.test.ts`.
- reviewer: qse
