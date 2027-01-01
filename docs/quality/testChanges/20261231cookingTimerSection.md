# Test change: the timer section goes live, on web and phones

TEST-CHANGE: `packages/apps/commise/features/cooking/src/timer/__tests__/useCookingTimerDock.test.tsx` blob=absent

- kind: delete
- reason: the old timer dock is deleted and the timer section takes its place (U9).
- coverage: `useTimerSection.test`, `trayRows.test`, `sectionView.test`, `timerSectionElement` (both platforms). Examples: "counts a running timer down while another is paused". "cancels the row it was pressed on, and the first still runs". "leaves the rows as they are when the store refuses a Cancel". "rings when the page opens while a timer rings already". "rounds up in the figure and in the words alike". "gives the focus to the second row’s Pause when that row is asked for". "stands in no live region, closed or open".
- reviewer: qse

TEST-CHANGE: `packages/apps/commise/features/cooking/src/timer/__tests__/timerDockView.test.ts` blob=absent

- kind: delete
- reason: the old timer dock is deleted and the timer section takes its place (U9).
- coverage: `useTimerSection.test`, `trayRows.test`, `sectionView.test`, `timerSectionElement` (both platforms). Examples: "counts a running timer down while another is paused". "cancels the row it was pressed on, and the first still runs". "leaves the rows as they are when the store refuses a Cancel". "rings when the page opens while a timer rings already". "rounds up in the figure and in the words alike". "gives the focus to the second row’s Pause when that row is asked for". "stands in no live region, closed or open".
- reviewer: qse

TEST-CHANGE: `packages/apps/commise/features/cooking/src/timer/__tests__/timerDockRows.test.tsx` blob=absent

- kind: delete
- reason: the old timer dock is deleted and the timer section takes its place (U9).
- coverage: `useTimerSection.test`, `trayRows.test`, `sectionView.test`, `timerSectionElement` (both platforms). Examples: "counts a running timer down while another is paused". "cancels the row it was pressed on, and the first still runs". "leaves the rows as they are when the store refuses a Cancel". "rings when the page opens while a timer rings already". "rounds up in the figure and in the words alike". "gives the focus to the second row’s Pause when that row is asked for". "stands in no live region, closed or open".
- reviewer: qse

TEST-CHANGE: `packages/apps/commise/features/cooking/src/timer/__tests__/timerDockRows.native.test.tsx` blob=absent

- kind: delete
- reason: the old timer dock is deleted and the timer section takes its place (U9).
- coverage: `useTimerSection.test`, `trayRows.test`, `sectionView.test`, `timerSectionElement` (both platforms). Examples: "counts a running timer down while another is paused". "cancels the row it was pressed on, and the first still runs". "leaves the rows as they are when the store refuses a Cancel". "rings when the page opens while a timer rings already". "rounds up in the figure and in the words alike". "gives the focus to the second row’s Pause when that row is asked for". "stands in no live region, closed or open".
- reviewer: qse

TEST-CHANGE: `packages/apps/commise/features/cooking/src/timer/__tests__/offerShownWithout.test.ts` blob=absent

- kind: delete
- reason: the rule ends: Start stays while other timers run (R46, R47).
- coverage: `startOffer.test`, "stays Start while the only timer is of %s (AE38)".
- reviewer: qse

TEST-CHANGE: `packages/apps/commise/features/cooking/src/timer/__tests__/stepOfferMs.test.ts` blob=absent

- kind: delete
- reason: only the old dock read the helper, which is deleted with its test.
- coverage: `startOffer.test`: "is nothing for a step with no stored time". Also "is nothing for a stored time of %i s, which no timer can have". Also "a step with no words before the timed step" in `CookingScreen.section.test`.
- reviewer: qse

TEST-CHANGE: `packages/apps/commise/features/cooking/src/__tests__/CookingTimerOffer.native.test.tsx` blob=absent

- kind: delete
- reason: the component is deleted: the approved Start is as wide as the column.
- coverage: `startOffer.test` and the Start rows of `CookingScreen.timerDock` on both platforms.
- reviewer: qse

TEST-CHANGE: `packages/apps/commise/features/cooking/src/__tests__/CookingTimerDock.test.tsx` blob=absent

- kind: delete
- reason: the component is deleted: the section pads itself.
- coverage: the "16 from each edge" claim of `CookingScreen.dock.yoga.native.test`, and "draws the section inside the page’s dock" in `CookingScreen.timerDock.test`.
- reviewer: qse

TEST-CHANGE: `packages/apps/commise/features/cooking/src/__tests__/CookingTimerDock.native.test.tsx` blob=absent

- kind: delete
- reason: the component is deleted: the section pads itself.
- coverage: the "16 from each edge" claim of `CookingScreen.dock.yoga.native.test`, and "draws the section inside the page’s dock" in `CookingScreen.timerDock.test`.
- reviewer: qse

TEST-CHANGE: `packages/apps/commise/ui/src/cookingTimerRow/__tests__/CookingTimerSummary.test.tsx` blob=absent

- kind: delete
- reason: the design system component ends with the old dock.
- coverage: `bars.native.test` and `timerSectionElement` on both platforms draw and press the rows that replace it.
- reviewer: qse

TEST-CHANGE: `packages/apps/commise/ui/src/cookingTimerRow/__tests__/CookingTimerSummary.native.test.tsx` blob=absent

- kind: delete
- reason: the design system component ends with the old dock.
- coverage: `bars.native.test` and `timerSectionElement` on both platforms draw and press the rows that replace it.
- reviewer: qse

TEST-CHANGE: `packages/apps/commise/ui/src/cookingTimerRow/__tests__/TimerRows.test.tsx` blob=absent

- kind: delete
- reason: the design system component ends with the old dock.
- coverage: `bars.native.test` and `timerSectionElement` on both platforms draw and press the rows that replace it.
- reviewer: qse

TEST-CHANGE: `packages/apps/commise/ui/src/cookingTimerRow/__tests__/TimerRows.native.test.tsx` blob=absent

- kind: delete
- reason: the design system component ends with the old dock.
- coverage: `bars.native.test` and `timerSectionElement` on both platforms draw and press the rows that replace it.
- reviewer: qse

TEST-CHANGE: `packages/apps/commise/features/cooking/tests/__integration__/useCookingSessionDock.integration.test.tsx` blob=absent

- kind: delete
- reason: the hook is deleted and the screen hook owns its work.
- coverage: every row lives on in `useCookingSectionScreen.integration.test`: no focus on opening. The step’s words after a move. The title on Done, and the step’s words after Cook it again. One alarm sound across leaving and coming back.
- reviewer: qse

TEST-CHANGE: `packages/apps/commise/features/cooking/src/__tests__/CookingScreen.dock.yoga.native.test.tsx` blob=5d332f2f11b3825a51666c611ad7542e41320759

- kind: fixtureEdit
- reason: the dock is made by `cookingDockElement`. A box stands for the bar, which the Yoga helper cannot lay out. One row is added: the open section beside the buttons is no higher than the dock. Two more rows hold the width of the closed bar beside the buttons. One more holds the edge with no timer. One holds the filled rows of the Finish question at 200% text (D219).
- coverage: its three claims stay. The side space of the real bar is held by "gives the closed bar its own space at both sides" in `CookingScreen.section.native.test`. That row is red without `paddingHorizontal` in `TimerBar.native`.
- reviewer: qse

TEST-CHANGE: `packages/apps/commise/features/cooking/tests/__integration__/useCookingAlarm.integration.test.tsx` blob=f6fa0afdaf840d27a740bd0baa4f49b25b0e1b69

- kind: fixtureEdit
- reason: the dock is made by the screen and section hooks. Stop and "+ 5 min" with the section closed move the focus to the closed bar (U9). The next ring without a body uses a timer of another recipe, since the screen moves an unmatched timer of its own recipe. The hook now takes `shown`, and every row passes true.
- coverage: every row kept, with the new row "+ time with the section closed: to the closed bar".
- reviewer: qse

TEST-CHANGE: `packages/apps/commise/features/cooking/src/__tests__/CookingScreen.timerDock.test.tsx` blob=b1bad7fa77fe321801e5a68b75fd0d9335761d76

- kind: assertionEdit
- reason: Start focuses the started line (D201). Cancel focuses the row’s Undo. The name comes from the step’s line (KTD12). The old dock’s words are gone.
- coverage: every row kept. The ring row also expects "Roast timer" in the dialog.
- reviewer: qse

TEST-CHANGE: `packages/apps/commise/features/cooking/src/__tests__/CookingScreen.timerDock.native.test.tsx` blob=17c16b1c42fda7eda390bde331d064146603959f

- kind: assertionEdit
- reason: the same changes on the phone, and the file comment says them.
- coverage: this file.
- reviewer: qse

TEST-CHANGE: `packages/apps/commise/features/cooking/src/__tests__/CookingScreen.timerKeepAwake.test.tsx` blob=46b0465614dce95f3434ec434fe4b0d30bf20f4a

- kind: assertionEdit
- reason: Start sends the line’s index, so the timer is named "Roast timer" and not "Step 2 timer" (KTD12).
- coverage: these files. The fallback "Step n" keeps its row in `useCookingSessionScreen.integration.test`.
- reviewer: qse

TEST-CHANGE: `packages/apps/commise/features/cooking/src/__tests__/CookingScreen.timerKeepAwake.native.test.tsx` blob=3aa8cbacadba0104472a11db2ccf95caff76f50e

- kind: assertionEdit
- reason: Start sends the line’s index, so the timer is named "Roast timer" and not "Step 2 timer" (KTD12).
- coverage: these files. The fallback "Step n" keeps its row in `useCookingSessionScreen.integration.test`.
- reviewer: qse

TEST-CHANGE: `packages/apps/commise/features/cooking/src/__tests__/CookingScreen.alarmSheet.native.test.tsx` blob=b70150aebff763b603ca851e8734683acf903c40

- kind: assertionEdit
- reason: with the section closed, the part to find is the closed bar and not Pause.
- coverage: these files.
- reviewer: qse

TEST-CHANGE: `packages/apps/commise/features/cooking/src/__tests__/CookingScreen.alarmClose.native.test.tsx` blob=ddf6af0ae0396d60ef210354a81b4646da2ea7ab

- kind: assertionEdit
- reason: with the section closed, the part to find is the closed bar and not Pause.
- coverage: these files.
- reviewer: qse

TEST-CHANGE: `packages/apps/commise/web/tests/e2e/cookingSnackbarColumn.spec.ts` blob=absent

- kind: delete
- reason: the plan deletes this file and the column half of `CookingFootInsets` in C4 (U12). The cooking page raises no Cancel message now.
- coverage: `stepColumnBand.test` and `CookingFootInsets.test` hold the place until C4.
- reviewer: qse

TEST-CHANGE: `packages/apps/commise/web/tests/e2e/snackbarRoom.spec.ts` blob=63118cdade6a528e5c02c6872b99db2c1f9ea017

- kind: specialCase
- reason: Cancel raises no message now, so the four Cancel rows go. The 200% row raises the exit message instead.
- coverage: the focused Undo and the end title at 200% are in `cookingTimerSection.spec`. The 200% row keeps its claim and also holds the message above the closed section.
- reviewer: qse

TEST-CHANGE: `packages/apps/commise/web/tests/e2e/cookingAlarm.spec.ts` blob=e9f77474b80e5014d5a317df27a7626284580214

- kind: assertionEdit
- reason: the button says "Start" (R46), and the phone flow proves the start by the started line. In the pseudo language the spec now takes the word from `pseudoString`, which also accents the "r".
- coverage: these files.
- reviewer: qse

TEST-CHANGE: `packages/apps/commise/mobile/.maestro/cooking/cookingAlarm.yaml` blob=1f44ca2bffe3cacd721a9dd904e0bb845ea19f7d

- kind: assertionEdit
- reason: the button says "Start" (R46), and the phone flow proves the start by the started line. Where the count needs a second line, the end title says "All done" (D215). The flow takes either.
- coverage: these files, and the exact words per size in `endTitleFit.test`.
- reviewer: qse

TEST-CHANGE: `packages/apps/commise/mobile/.maestro/cooking/cookingIngredients.yaml` blob=e19c80c2e17eac3aad006b88c26161cb4b80a2de

- kind: assertionEdit
- reason: where the count needs a second line, the end title says "All done" (D215). The flow takes either.
- coverage: the exact words per size in `endTitleFit.test`.
- reviewer: qse

TEST-CHANGE: `packages/apps/commise/mobile/.maestro/cooking/cookingSystemBack.yaml` blob=d3d33053841c1b502ebc9d3511b62b7b6801d36a

- kind: assertionEdit
- reason: where the count needs a second line, the end title says "All done" (D215). The flow takes either.
- coverage: the exact words per size in `endTitleFit.test`.
- reviewer: qse

TEST-CHANGE: `packages/apps/commise/mobile/.maestro/cooking/cookingModeFlow.yaml` blob=754fe2e63440f38ad4732abe8b38ce3f9d9611fe

- kind: assertionEdit
- reason: where the count needs a second line, the end title says "All done" (D215). The flow takes either.
- coverage: the exact words per size in `endTitleFit.test`.
- reviewer: qse

TEST-CHANGE: `packages/apps/commise/features/cooking/src/page/__tests__/CookingHeading.test.tsx` blob=30bb26eadde72318b715d8eead389a4e9665f0b7

- kind: assertionEdit
- reason: the heading buttons are the row size, 48 high (U9).
- coverage: this file and the 48 and 64 rows of `CookingHeading.native.test`.
- reviewer: qse

TEST-CHANGE: `packages/apps/commise/ui/src/text/__tests__/scaledType.test.ts` blob=6f5abb9e607a416b6e0630c3dc632d262d7e64ed

- kind: delete
- reason: the `figureLarge` role ends with the old dock.
- coverage: no other row changed. The `timerFigure` rows stay.
- reviewer: qse

TEST-CHANGE: `packages/apps/commise/ui/src/tokens/__tests__/typeRoles.test.ts` blob=d107d818af218dbe3a342983b7492a28168dfc70

- kind: delete
- reason: the `figureLarge` role ends with the old dock.
- coverage: no other row changed. The `timerFigure` rows stay.
- reviewer: qse

TEST-CHANGE: `packages/apps/commise/ui/src/tokens/__tests__/typeScale.test.ts` blob=df5d7c90ad5d8aa26d423136cf0cb6c8b7fc623d

- kind: delete
- reason: the `figureLarge` role ends with the old dock.
- coverage: no other row changed. The `timerFigure` rows stay.
- reviewer: qse

TEST-CHANGE: `packages/apps/commise/ui/src/tokens/__tests__/webTokens.snapshot.test.ts` blob=abda8ab1fb99d7713676bb36e0a0a7bc15be8c20

- kind: delete
- reason: the `figureLarge` role ends with the old dock.
- coverage: no other row changed. The `timerFigure` rows stay.
- reviewer: qse

TEST-CHANGE: `packages/apps/commise/features/cooking/src/timer/__tests__/timerStore.test.ts` blob=f20f1c67b135b75aed8fa0da74177721a2db31f5

- kind: assertionEdit
- reason: a cook may hold ten timers. A refused start gives back its Undo and is told. A start takes only its own offer’s Undo.
- coverage: these files. The limit rows use nine filler timers and expect the eleventh to be refused.
- reviewer: qse

TEST-CHANGE: `packages/apps/commise/features/cooking/src/timer/__tests__/timerStoreKept.test.ts` blob=45f7f00cbf8b1940b6d87508ef1ca8d1ee31e79b

- kind: assertionEdit
- reason: a cook may hold ten timers. A refused start gives back its Undo and is told. A start takes only its own offer’s Undo. A refused start now also says its recipe and its step.
- coverage: these files. The limit rows use nine filler timers and expect the eleventh to be refused.
- reviewer: qse

TEST-CHANGE: `packages/apps/commise/features/cooking/src/timer/__tests__/timerProviderCases.tsx` blob=9788bc108c2ca28686edec5807749d0184bc8d7a

- kind: assertionEdit
- reason: a cook may hold ten timers. A refused start gives back its Undo and is told. A start takes only its own offer’s Undo.
- coverage: these files. The limit rows use nine filler timers and expect the eleventh to be refused.
- reviewer: qse

TEST-CHANGE: `packages/apps/commise/features/cooking/tests/__integration__/cookingTimer.integration.test.ts` blob=eda4761f4b5482cb1e0f84086e22fea11cfacf5e

- kind: assertionEdit
- reason: a cook may hold ten timers. A refused start gives back its Undo and is told. A start takes only its own offer’s Undo.
- coverage: these files. The limit rows use nine filler timers and expect the eleventh to be refused.
- reviewer: qse

TEST-CHANGE: `packages/apps/commise/features/cooking/src/timer/__tests__/TimerProvider.test.tsx` blob=56f3bf13975c771a34f60a9fd7a37d71515a6fc8

- kind: fixtureEdit
- reason: the provider also gives the hint record.
- coverage: "gives descendants the hint record it was given".
- reviewer: qse

TEST-CHANGE: `packages/apps/commise/features/cooking/src/timer/__tests__/exitMessage.test.ts` blob=d7f97053ad60a9db3d9f926f1a48e1b814e0fa2e

- kind: assertionEdit
- reason: the message counts several timers (R57), and one fixture read uses `.at(0)` so its guard is typed.
- coverage: this file.
- reviewer: qse

TEST-CHANGE: `packages/apps/commise/features/cooking/src/__tests__/useCookingSessionScreen.test.tsx` blob=760814ab4e6b2d10c7e902f5df5fd48811210af8

- kind: assertionEdit
- reason: the screen note names the last timer when two or more hold it. Timers follow an edited recipe (R47, R56).
- coverage: these files.
- reviewer: qse

TEST-CHANGE: `packages/apps/commise/features/cooking/tests/__integration__/useCookingSessionScreen.integration.test.tsx` blob=810b775aba651475e601fc009e7730ea3c9a1b0f

- kind: assertionEdit
- reason: the screen note names the last timer when two or more hold it. Timers follow an edited recipe (R47, R56).
- coverage: these files.
- reviewer: qse

TEST-CHANGE: `packages/tools/repoGuards/__tests__/patternRegister.test.ts` blob=7782ea472f9d0cecada8cc9f31b772773dd2653c

- kind: specialCase
- reason: six parts of the dock are orchestration on a phone, where they read the room. They render on the web, where they only place their children.
- coverage: the row still compares the list with the catalogue, so a part that joins or leaves turns it red.
- reviewer: qse
