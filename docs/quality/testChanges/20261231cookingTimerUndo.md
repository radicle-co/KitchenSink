# Test change: each cancelled cooking timer keeps its own Undo (0019-P3)

TEST-CHANGE: `packages/apps/commise/features/cooking/src/__tests__/CookingScreen.alarmClose.native.test.tsx` blob=8248a96c8872e268f6cd278a27b5ac1fde0743d4

- kind: assertionEdit
- reason: the Undo is a list and `restore` names an id, so the fixtures and calls changed shape; the cook sees no change.
- coverage: this file, with the same expected words, counts and buttons. The planted defects for the Undo list turn `timer.test.ts` and `timerStoreKept.test.ts` red.
- reviewer: qse

TEST-CHANGE: `packages/apps/commise/features/cooking/src/__tests__/CookingScreen.alarmSheet.test.tsx` blob=b5f94fe530ec4beffa378255a3406bfb7c39c8a1

- kind: assertionEdit
- reason: the Undo is a list and `restore` names an id, so the fixtures and calls changed shape; the cook sees no change.
- coverage: this file, with the same expected words, counts and buttons. The planted defects for the Undo list turn `timer.test.ts` and `timerStoreKept.test.ts` red.
- reviewer: qse

TEST-CHANGE: `packages/apps/commise/features/cooking/src/__tests__/allSteps.test.ts` blob=bfa0036d990fe8785821c4741324fd225e442c97

- kind: assertionEdit
- reason: the Undo is a list and `restore` names an id, so the fixtures and calls changed shape; the cook sees no change.
- coverage: this file, with the same expected words, counts and buttons. The planted defects for the Undo list turn `timer.test.ts` and `timerStoreKept.test.ts` red.
- reviewer: qse

TEST-CHANGE: `packages/apps/commise/features/cooking/src/timer/__tests__/exitMessage.test.ts` blob=fa0ad44be191430b26b37977b236ea716e1c35c6

- kind: assertionEdit
- reason: the Undo is a list and `restore` names an id, so the fixtures and calls changed shape; the cook sees no change.
- coverage: this file, with the same expected words, counts and buttons. The planted defects for the Undo list turn `timer.test.ts` and `timerStoreKept.test.ts` red.
- reviewer: qse

TEST-CHANGE: `packages/apps/commise/features/cooking/src/timer/__tests__/offerShownWithout.test.ts` blob=bc14061e3a6a2b307f7ae60e99f3ff7b82d2c545

- kind: assertionEdit
- reason: the Undo is a list and `restore` names an id, so the fixtures and calls changed shape; the cook sees no change.
- coverage: this file, with the same expected words, counts and buttons. The planted defects for the Undo list turn `timer.test.ts` and `timerStoreKept.test.ts` red.
- reviewer: qse

TEST-CHANGE: `packages/apps/commise/features/cooking/src/timer/__tests__/timerDockView.test.ts` blob=31c39cedd41f8aa2385fce4e213dd6760df1ebf1

- kind: assertionEdit
- reason: the Undo is a list and `restore` names an id, so the fixtures and calls changed shape; the cook sees no change.
- coverage: this file, with the same expected words, counts and buttons. The planted defects for the Undo list turn `timer.test.ts` and `timerStoreKept.test.ts` red.
- reviewer: qse

TEST-CHANGE: `packages/apps/commise/features/cooking/src/timer/__tests__/timerProviderCases.tsx` blob=f738c471b88f69f345fb5471cbe6856da23bd7e7

- kind: assertionEdit
- reason: `useCookingTimers().undoId` had no production reader and is gone.
- coverage: this file: the exact `order` with its one held slot.
- reviewer: qse

TEST-CHANGE: `packages/apps/commise/features/cooking/src/timer/__tests__/timerStoreKept.test.ts` blob=a03e44935813adbf8aaa4e93cecad1afe3a40693

- kind: assertionEdit
- reason: the Undo is a list; new rows cover refusals, two tabs and two Undos.
- coverage: this file. Red with a reread on a refusal only, and with a refused restore that gives back the whole list.
- reviewer: qse

TEST-CHANGE: `packages/apps/commise/features/cooking/src/timer/__tests__/useCookingTimerDock.test.tsx` blob=ba68a764d9078ea7812e5f4282ed70ba1a402593

- kind: assertionEdit
- reason: the dock reads the Undo of the timer it cancelled, out of a list.
- coverage: this file. Red with the dock reading the first Undo.
- reviewer: qse

TEST-CHANGE: `packages/apps/commise/features/cooking/tests/__integration__/cookingTimer.integration.test.ts` blob=75c0990900cf1cefb8a2e42304ddb39ee35e9014

- kind: assertionEdit
- reason: the Undo is a list and `restore` names an id, so the fixtures and calls changed shape; the cook sees no change.
- coverage: this file, with the same expected words, counts and buttons. The planted defects for the Undo list turn `timer.test.ts` and `timerStoreKept.test.ts` red.
- reviewer: qse

TEST-CHANGE: `packages/apps/commise/features/cooking/tests/__integration__/useCookingAlarm.integration.test.tsx` blob=dec6f0ea3df03758e05e4234517719d518bd59b3

- kind: assertionEdit
- reason: the Undo is a list and `restore` names an id, so the fixtures and calls changed shape; the cook sees no change.
- coverage: this file, with the same expected words, counts and buttons. The planted defects for the Undo list turn `timer.test.ts` and `timerStoreKept.test.ts` red.
- reviewer: qse

TEST-CHANGE: `packages/apps/commise/features/recipes/src/session/kept/__tests__/keptOriginLine.test.ts` blob=076ccd8a76036e4cb0732873b9f364c8a6d3ce0f

- kind: assertionEdit
- reason: `keptTimerOf` lost its clock argument.
- coverage: this file. The assertions are as before.
- reviewer: qse

TEST-CHANGE: `packages/apps/commise/features/recipes/src/session/kept/__tests__/keptRecordFormat.test.ts` blob=2da6f6d47417243ceac2a60256240eb2cc7f0d73

- kind: assertionEdit
- reason: `pausedAt` moved from a record-only field to the engine; the stored bytes did not change.
- coverage: this file, whose stored strings are unchanged.
- reviewer: qse

TEST-CHANGE: `packages/apps/commise/features/recipes/src/session/kept/__tests__/keptSessionStoreAway.test.ts` blob=a0a2ab5a6e0584d51eccff9a74f2eff802b51cbb

- kind: assertionEdit
- reason: the Undo is a list and `restore` names an id, so the fixtures and calls changed shape; the cook sees no change.
- coverage: this file, with the same expected words, counts and buttons. The planted defects for the Undo list turn `timer.test.ts` and `timerStoreKept.test.ts` red.
- reviewer: qse

TEST-CHANGE: `packages/apps/commise/features/recipes/src/session/kept/__tests__/keptTimerAdapter.test.ts` blob=6ed5cd006b21e6193d0d2a430a2a44be6caff083

- kind: assertionEdit
- reason: a paused timer now carries `pausedAt` from the engine, so the adapter no longer takes a clock.
- coverage: this file and `keptTimerCommands.test.ts`. Red when `pausedAt` is wrong.
- reviewer: qse

TEST-CHANGE: `packages/apps/commise/features/recipes/src/session/kept/__tests__/keptTimerCommands.test.ts` blob=a54b9d8e7af7a8eb697950ac5e767b83090f6485

- kind: assertionEdit
- reason: the command takes a list of Undos; new rows cover `silence` and two Undos.
- coverage: this file. Red with a silence that stamps another timer.
- reviewer: qse

TEST-CHANGE: `packages/apps/commise/features/recipes/src/session/kept/__tests__/keptTimerDuration.test.ts` blob=d1842eb73d22a036f5598688e7f25c0c9014abcb

- kind: assertionEdit
- reason: the Undo is a list and `restore` names an id, so the fixtures and calls changed shape; the cook sees no change.
- coverage: this file, with the same expected words, counts and buttons. The planted defects for the Undo list turn `timer.test.ts` and `timerStoreKept.test.ts` red.
- reviewer: qse

TEST-CHANGE: `packages/shared/cooking/src/__tests__/timer.property.test.ts` blob=969a767411eaa42448fb205571bc664ebaec256c

- kind: assertionEdit
- reason: the rules for the Undo are exact for each command, over a list.
- coverage: this file, which also proves that it reaches two Undos. Red with a start that drops every Undo.
- reviewer: qse

TEST-CHANGE: `packages/shared/cooking/src/__tests__/timer.test.ts` blob=5e8eeb8c8253aaf75a40ed47be46ad670e991f5a

- kind: assertionEdit
- reason: each cancelled timer keeps its own Undo, so "a second cancel replaces it" is now "both are held"; limit rows type `limit: 1`.
- coverage: this file and `timer.property.test.ts`. Red with the last cancel winning, `restore` taking the first Undo, `discardUndo` dropping all.
- reviewer: qse

TEST-CHANGE: `packages/shared/cooking/src/__tests__/timerAway.test.ts` blob=d075ee28d54750a9f515008a84dc395cd59f2b11

- kind: assertionEdit
- reason: the Undo is a list and `restore` names an id, so the fixtures and calls changed shape; the cook sees no change.
- coverage: this file, with the same expected words, counts and buttons. The planted defects for the Undo list turn `timer.test.ts` and `timerStoreKept.test.ts` red.
- reviewer: qse

TEST-CHANGE: `packages/shared/cooking/src/__tests__/timerOriginLine.test.ts` blob=36a20572004d06ebc909d48939854e34ca67d9cd

- kind: assertionEdit
- reason: the Undo is a list and `restore` names an id, so the fixtures and calls changed shape; the cook sees no change.
- coverage: this file, with the same expected words, counts and buttons. The planted defects for the Undo list turn `timer.test.ts` and `timerStoreKept.test.ts` red.
- reviewer: qse

TEST-CHANGE: `packages/shared/cooking/tests/timer.integration.test.ts` blob=8b66bae54bc601268a056891e9ae37b2357c4762

- kind: assertionEdit
- reason: the Undo is a list and `restore` names an id, so the fixtures and calls changed shape; the cook sees no change.
- coverage: this file, with the same expected words, counts and buttons. The planted defects for the Undo list turn `timer.test.ts` and `timerStoreKept.test.ts` red.
- reviewer: qse
