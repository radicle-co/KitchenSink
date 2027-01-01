# Test changes: the cooking page goes live (0019-C1)

TEST-CHANGE: `packages/apps/commise/features/cooking/src/__tests__/CookingFrame.test.tsx` blob=absent

- kind: delete
- reason: the frame is replaced by the page parts; the preview in the foot and the 680 width end (R40).
- coverage: `packages/apps/commise/features/cooking/src/page/__tests__/frame.test.tsx`, `packages/apps/commise/features/cooking/src/page/__tests__/frame.native.test.tsx` and `packages/apps/commise/features/cooking/src/__tests__/CookingScreen.page.test.tsx` and `packages/apps/commise/features/cooking/src/__tests__/CookingScreen.page.native.test.tsx`.
- reviewer: qse

TEST-CHANGE: `packages/apps/commise/features/cooking/src/__tests__/CookingFrame.native.test.tsx` blob=absent

- kind: delete
- reason: the frame is replaced by the page parts; the preview in the foot and the 680 width end (R40).
- coverage: `packages/apps/commise/features/cooking/src/page/__tests__/frame.test.tsx`, `packages/apps/commise/features/cooking/src/page/__tests__/frame.native.test.tsx` and `packages/apps/commise/features/cooking/src/__tests__/CookingScreen.page.test.tsx` and `packages/apps/commise/features/cooking/src/__tests__/CookingScreen.page.native.test.tsx`.
- reviewer: qse

TEST-CHANGE: `packages/apps/commise/features/cooking/src/__tests__/CookingTopBar.test.tsx` blob=absent

- kind: delete
- reason: the top bar is replaced by `CookingHeading`.
- coverage: `packages/apps/commise/features/cooking/src/page/__tests__/CookingHeading.test.tsx`, `packages/apps/commise/features/cooking/src/page/__tests__/CookingHeading.native.test.tsx` and `packages/apps/commise/features/cooking/src/page/__tests__/headingFit.test.ts`.
- reviewer: qse

TEST-CHANGE: `packages/apps/commise/features/cooking/src/__tests__/CookingTopBar.native.test.tsx` blob=absent

- kind: delete
- reason: the top bar is replaced by `CookingHeading`.
- coverage: `packages/apps/commise/features/cooking/src/page/__tests__/CookingHeading.test.tsx`, `packages/apps/commise/features/cooking/src/page/__tests__/CookingHeading.native.test.tsx` and `packages/apps/commise/features/cooking/src/page/__tests__/headingFit.test.ts`.
- reviewer: qse

TEST-CHANGE: `packages/apps/commise/features/cooking/src/__tests__/CookingNav.test.tsx` blob=absent

- kind: delete
- reason: the two buttons are replaced by `CookingDockActions`; equal halves and quiet-or-filled by ticks end (R48).
- coverage: `packages/apps/commise/features/cooking/src/page/__tests__/dock.test.tsx`, `packages/apps/commise/features/cooking/src/page/__tests__/dock.native.test.tsx` and `packages/apps/commise/features/cooking/src/page/__tests__/dockFit.test.ts`.
- reviewer: qse

TEST-CHANGE: `packages/apps/commise/features/cooking/src/__tests__/CookingNav.native.test.tsx` blob=absent

- kind: delete
- reason: the two buttons are replaced by `CookingDockActions`; equal halves and quiet-or-filled by ticks end (R48).
- coverage: `packages/apps/commise/features/cooking/src/page/__tests__/dock.test.tsx`, `packages/apps/commise/features/cooking/src/page/__tests__/dock.native.test.tsx` and `packages/apps/commise/features/cooking/src/page/__tests__/dockFit.test.ts`.
- reviewer: qse

TEST-CHANGE: `packages/apps/commise/features/cooking/src/__tests__/CookingNextPreview.test.tsx` blob=absent

- kind: delete
- reason: the one-line preview is replaced by the coming steps in full (R2).
- coverage: `packages/apps/commise/features/cooking/src/page/__tests__/comingParts.test.tsx` and `packages/apps/commise/features/cooking/src/page/__tests__/comingParts.native.test.tsx`.
- reviewer: qse

TEST-CHANGE: `packages/apps/commise/features/cooking/src/__tests__/CookingNextPreview.native.test.tsx` blob=absent

- kind: delete
- reason: the one-line preview is replaced by the coming steps in full (R2).
- coverage: `packages/apps/commise/features/cooking/src/page/__tests__/comingParts.test.tsx` and `packages/apps/commise/features/cooking/src/page/__tests__/comingParts.native.test.tsx`.
- reviewer: qse

TEST-CHANGE: `packages/apps/commise/features/cooking/src/__tests__/CookingStep.test.tsx` blob=absent

- kind: delete
- reason: the step is replaced by `NowStep`; the line count, the ticked summary and Up next end (R4, R36).
- coverage: `packages/apps/commise/features/cooking/src/page/__tests__/stepParts.test.tsx` and `packages/apps/commise/features/cooking/src/page/__tests__/stepParts.native.test.tsx` and `packages/apps/commise/features/cooking/src/__tests__/CookingScreen.page.test.tsx` and `packages/apps/commise/features/cooking/src/__tests__/CookingScreen.page.native.test.tsx`.
- reviewer: qse

TEST-CHANGE: `packages/apps/commise/features/cooking/src/__tests__/CookingStep.native.test.tsx` blob=absent

- kind: delete
- reason: the step is replaced by `NowStep`; the line count, the ticked summary and Up next end (R4, R36).
- coverage: `packages/apps/commise/features/cooking/src/page/__tests__/stepParts.test.tsx` and `packages/apps/commise/features/cooking/src/page/__tests__/stepParts.native.test.tsx` and `packages/apps/commise/features/cooking/src/__tests__/CookingScreen.page.test.tsx` and `packages/apps/commise/features/cooking/src/__tests__/CookingScreen.page.native.test.tsx`.
- reviewer: qse

TEST-CHANGE: `packages/apps/commise/features/cooking/src/__tests__/CookingStep.fit.native.test.tsx` blob=absent

- kind: delete
- reason: the step is replaced; its fit and layout rows follow the new line.
- coverage: `packages/apps/commise/features/cooking/src/__tests__/nowStepFit.yoga.native.test.tsx` and `packages/apps/commise/features/cooking/src/page/__tests__/stepParts.test.tsx` and `packages/apps/commise/features/cooking/src/page/__tests__/stepParts.native.test.tsx`.
- reviewer: qse

TEST-CHANGE: `packages/apps/commise/features/cooking/src/__tests__/CookingStep.layout.yoga.native.test.tsx` blob=absent

- kind: delete
- reason: the step is replaced; its fit and layout rows follow the new line.
- coverage: `packages/apps/commise/features/cooking/src/__tests__/nowStepFit.yoga.native.test.tsx` and `packages/apps/commise/features/cooking/src/page/__tests__/stepParts.test.tsx` and `packages/apps/commise/features/cooking/src/page/__tests__/stepParts.native.test.tsx`.
- reviewer: qse

TEST-CHANGE: `packages/apps/commise/features/cooking/src/__tests__/CookingLineRow.test.tsx` blob=absent

- kind: delete
- reason: the row is replaced by `NowStepLine`; a ticked line is not struck and text never steps down (R4, R36).
- coverage: `packages/apps/commise/features/cooking/src/page/__tests__/stepParts.test.tsx` and `packages/apps/commise/features/cooking/src/page/__tests__/stepParts.native.test.tsx`, `packages/apps/commise/features/cooking/src/__tests__/nowStepFit.yoga.native.test.tsx` and `packages/apps/commise/features/cooking/src/__tests__/nowStepPress.native.test.tsx`.
- reviewer: qse

TEST-CHANGE: `packages/apps/commise/features/cooking/src/__tests__/CookingLineRow.native.test.tsx` blob=absent

- kind: delete
- reason: the row is replaced by `NowStepLine`; a ticked line is not struck and text never steps down (R4, R36).
- coverage: `packages/apps/commise/features/cooking/src/page/__tests__/stepParts.test.tsx` and `packages/apps/commise/features/cooking/src/page/__tests__/stepParts.native.test.tsx`, `packages/apps/commise/features/cooking/src/__tests__/nowStepFit.yoga.native.test.tsx` and `packages/apps/commise/features/cooking/src/__tests__/nowStepPress.native.test.tsx`.
- reviewer: qse

TEST-CHANGE: `packages/apps/commise/features/cooking/src/__tests__/CookingLineRow.fit.test.tsx` blob=absent

- kind: delete
- reason: the row is replaced by `NowStepLine`; a ticked line is not struck and text never steps down (R4, R36).
- coverage: `packages/apps/commise/features/cooking/src/page/__tests__/stepParts.test.tsx` and `packages/apps/commise/features/cooking/src/page/__tests__/stepParts.native.test.tsx`, `packages/apps/commise/features/cooking/src/__tests__/nowStepFit.yoga.native.test.tsx` and `packages/apps/commise/features/cooking/src/__tests__/nowStepPress.native.test.tsx`.
- reviewer: qse

TEST-CHANGE: `packages/apps/commise/features/cooking/src/__tests__/CookingTwoColumnLayout.test.tsx` blob=absent

- kind: delete
- reason: the layout is replaced by `CookingBody` and `CookingAside`; the column starts at 1024.
- coverage: `packages/apps/commise/features/cooking/src/__tests__/CookingScreen.page.test.tsx` and `packages/apps/commise/features/cooking/src/__tests__/CookingScreen.page.native.test.tsx` and `packages/apps/commise/features/cooking/src/__tests__/CookingScreen.ingredients.test.tsx`.
- reviewer: qse

TEST-CHANGE: `packages/apps/commise/features/cooking/src/__tests__/CookingTwoColumnLayout.native.test.tsx` blob=absent

- kind: delete
- reason: the layout is replaced by `CookingBody` and `CookingAside`; the column starts at 1024.
- coverage: `packages/apps/commise/features/cooking/src/__tests__/CookingScreen.page.test.tsx` and `packages/apps/commise/features/cooking/src/__tests__/CookingScreen.page.native.test.tsx` and `packages/apps/commise/features/cooking/src/__tests__/CookingScreen.ingredients.test.tsx`.
- reviewer: qse

TEST-CHANGE: `packages/apps/commise/features/cooking/src/__tests__/cookingTwoColumnLayoutProps.test.ts` blob=absent

- kind: delete
- reason: the layout it described is deleted.
- coverage: `packages/apps/commise/features/cooking/src/page/__tests__/pageLayout.test.ts`.
- reviewer: qse

TEST-CHANGE: `packages/apps/commise/features/cooking/src/__tests__/CookingDone.test.tsx` blob=absent

- kind: delete
- reason: Done is replaced by `CookingEnd` and the dock.
- coverage: `packages/apps/commise/features/cooking/src/page/__tests__/end.test.tsx`, `packages/apps/commise/features/cooking/src/page/__tests__/end.native.test.tsx`, `packages/apps/commise/features/cooking/src/__tests__/CookingScreen.page.test.tsx` and `packages/apps/commise/features/cooking/src/__tests__/CookingScreen.page.native.test.tsx`.
- reviewer: qse

TEST-CHANGE: `packages/apps/commise/features/cooking/src/__tests__/CookingDone.native.test.tsx` blob=absent

- kind: delete
- reason: Done is replaced by `CookingEnd` and the dock.
- coverage: `packages/apps/commise/features/cooking/src/page/__tests__/end.test.tsx`, `packages/apps/commise/features/cooking/src/page/__tests__/end.native.test.tsx`, `packages/apps/commise/features/cooking/src/__tests__/CookingScreen.page.test.tsx` and `packages/apps/commise/features/cooking/src/__tests__/CookingScreen.page.native.test.tsx`.
- reviewer: qse

TEST-CHANGE: `packages/apps/commise/features/cooking/src/__tests__/CookingDoneActions.test.tsx` blob=absent

- kind: delete
- reason: the two Done actions are dock actions now.
- coverage: `packages/apps/commise/features/cooking/src/__tests__/CookingScreen.page.test.tsx` and `packages/apps/commise/features/cooking/src/__tests__/CookingScreen.page.native.test.tsx`.
- reviewer: qse

TEST-CHANGE: `packages/apps/commise/features/cooking/src/__tests__/CookingDoneActions.native.test.tsx` blob=absent

- kind: delete
- reason: the two Done actions are dock actions now.
- coverage: `packages/apps/commise/features/cooking/src/__tests__/CookingScreen.page.test.tsx` and `packages/apps/commise/features/cooking/src/__tests__/CookingScreen.page.native.test.tsx`.
- reviewer: qse

TEST-CHANGE: `packages/apps/commise/features/cooking/src/__tests__/cookingStepView.test.ts` blob=absent

- kind: delete
- reason: the model is replaced by `pageView`; Show, the summary and Up next end.
- coverage: `packages/apps/commise/features/cooking/src/page/__tests__/pageView.test.ts` and `packages/apps/commise/features/cooking/src/__tests__/pageViewTicks.test.ts`.
- reviewer: qse

TEST-CHANGE: `packages/apps/commise/features/cooking/src/__tests__/focusLineType.test.ts` blob=absent

- kind: delete
- reason: the focus line type is replaced by the step text role.
- coverage: `packages/apps/commise/features/cooking/src/page/__tests__/pageClassTable.test.ts`, `packages/apps/commise/web/tests/e2e/cookingMode.spec.ts` (the current line type).
- reviewer: qse

TEST-CHANGE: `packages/apps/commise/features/cooking/src/__tests__/useIsTwoColumn.test.tsx` blob=absent

- kind: delete
- reason: the hook is deleted; the room decides.
- coverage: the `useCookingRoom` tests and `packages/apps/commise/features/cooking/src/__tests__/CookingScreen.page.test.tsx` and `packages/apps/commise/features/cooking/src/__tests__/CookingScreen.page.native.test.tsx`.
- reviewer: qse

TEST-CHANGE: `packages/apps/commise/features/cooking/src/__tests__/cookingFocusTarget.test.ts` blob=absent

- kind: delete
- reason: a ticked line stays in its place, so no focus is lost by a tick (KTD17).
- coverage: `packages/apps/commise/features/cooking/src/__tests__/CookingScreen.page.test.tsx` and `packages/apps/commise/features/cooking/src/__tests__/CookingScreen.page.native.test.tsx`.
- reviewer: qse

TEST-CHANGE: `packages/apps/commise/features/cooking/src/ingredients/__tests__/CookingScaleNote.test.tsx` blob=absent

- kind: delete
- reason: `ServingsNote` takes its place, without a button.
- coverage: `packages/apps/commise/features/cooking/src/__tests__/CookingScreen.ingredients.test.tsx` and `packages/apps/commise/features/cooking/src/ingredients/__tests__/useCookingIngredientsPanel.test.tsx`.
- reviewer: qse

TEST-CHANGE: `packages/apps/commise/features/cooking/src/ingredients/__tests__/CookingScaleNote.native.test.tsx` blob=absent

- kind: delete
- reason: `ServingsNote` takes its place, without a button.
- coverage: `packages/apps/commise/features/cooking/src/__tests__/CookingScreen.ingredients.test.tsx` and `packages/apps/commise/features/cooking/src/ingredients/__tests__/useCookingIngredientsPanel.test.tsx`.
- reviewer: qse

TEST-CHANGE: `packages/apps/commise/features/cooking/src/ingredients/__tests__/cookingScaleNoteProps.test.ts` blob=absent

- kind: delete
- reason: `ServingsNote` takes its place, without a button.
- coverage: `packages/apps/commise/features/cooking/src/__tests__/CookingScreen.ingredients.test.tsx` and `packages/apps/commise/features/cooking/src/ingredients/__tests__/useCookingIngredientsPanel.test.tsx`.
- reviewer: qse

TEST-CHANGE: `packages/apps/commise/features/cooking/src/__tests__/CookingScreen.test.tsx` blob=bb7b50eca9bb211e4b0fee74ce37eca41fda31e3

- kind: assertionEdit
- reason: focus follows a move (KTD17); a ticked line stays (R4); the preview, the line count and Show end.
- coverage: this file and `packages/apps/commise/features/cooking/src/__tests__/CookingScreen.page.test.tsx`. Left out: "closes the ticked lines when Show is pressed again", because Show ends.
- reviewer: qse

TEST-CHANGE: `packages/apps/commise/features/cooking/src/__tests__/CookingScreen.native.test.tsx` blob=1d679c9d371aed6a94f0a6c01e5ea517fa039227

- kind: assertionEdit
- reason: focus follows a move (KTD17); a ticked line stays (R4); the preview, the line count and Show end.
- coverage: this file and `packages/apps/commise/features/cooking/src/__tests__/CookingScreen.page.native.test.tsx`. Left out: "still moves focus to the new focus line on a tick after that opening", because no tick moves focus.
- reviewer: qse

TEST-CHANGE: `packages/apps/commise/features/cooking/src/__tests__/CookingScreen.ingredients.test.tsx` blob=5fa2a958b665ccfdb5ee5232beaf29a898fa6e2c

- kind: assertionEdit
- reason: the column starts at 1024 and 62rem; the note has no button.
- coverage: this file, on both sides of the edge.
- reviewer: qse

TEST-CHANGE: `packages/apps/commise/features/cooking/src/__tests__/CookingScreen.ingredients.native.test.tsx` blob=98c9cc067e308c0653c265eef43f53877dae7bac

- kind: assertionEdit
- reason: the column starts at 1024; the note has no button.
- coverage: this file, on both sides of the edge.
- reviewer: qse

TEST-CHANGE: `packages/apps/commise/features/cooking/src/__tests__/CookingScreen.alarmSheet.test.tsx` blob=f126eb718105442b358967c2b67c618f8862d9ee

- kind: assertionEdit
- reason: only the way to find a part changed.
- coverage: this file.
- reviewer: qse

TEST-CHANGE: `packages/apps/commise/features/cooking/src/__tests__/CookingScreen.timerDock.test.tsx` blob=34a63f76f922008a93c9c3cec2b7ab1b42f90799

- kind: assertionEdit
- reason: only the way to find a part changed, and focus after Cook it again is on step 1 (KTD17).
- coverage: this file.
- reviewer: qse

TEST-CHANGE: `packages/apps/commise/features/cooking/src/__tests__/CookingScreen.timerDock.native.test.tsx` blob=733788dfee181ebdac7b89a70f3b686feb9561ca

- kind: assertionEdit
- reason: only the way to find a part changed, and focus after Cook it again is on step 1 (KTD17); the report mock is cleared after setup because a loading dock reports 0.
- coverage: this file.
- reviewer: qse

TEST-CHANGE: `packages/apps/commise/features/cooking/src/__tests__/CookingTimerDock.test.tsx` blob=93fa6cacda280adbb13b3d782c92a8326446959c

- kind: assertionEdit
- reason: the timer dock adds no gutter of its own; the page dock has it.
- coverage: `packages/apps/commise/features/cooking/src/__tests__/CookingScreen.timerDock.test.tsx` and `packages/apps/commise/features/cooking/src/__tests__/CookingScreen.dock.yoga.native.test.tsx`.
- reviewer: qse

TEST-CHANGE: `packages/apps/commise/features/cooking/src/__tests__/CookingTimerDock.native.test.tsx` blob=77d2f637ca5e0cd35a309a0b6b704cf5e0bfa4c8

- kind: assertionEdit
- reason: the timer dock adds no gutter of its own; the page dock has it.
- coverage: `packages/apps/commise/features/cooking/src/__tests__/CookingScreen.timerDock.native.test.tsx` and `packages/apps/commise/features/cooking/src/__tests__/CookingScreen.dock.yoga.native.test.tsx`.
- reviewer: qse

TEST-CHANGE: `packages/apps/commise/features/cooking/src/__tests__/CookingFootInsets.test.tsx` blob=9c1422fb1e070667f84747428b80794675545e47

- kind: assertionEdit
- reason: the bar is centred on the step column; the measured element changed.
- coverage: this file.
- reviewer: qse

TEST-CHANGE: `packages/apps/commise/features/cooking/src/__tests__/cookingCopy.test.ts` blob=b23cebee1f2240e6aea71ab254e80251d83a16e1

- kind: assertionEdit
- reason: "Start step n" ends; "Next step" stays when all is ticked (R48).
- coverage: this file.
- reviewer: qse

TEST-CHANGE: `packages/apps/commise/features/cooking/src/__tests__/messages.test.ts` blob=13ffe68a20b7d1702a4346ae0d96e12a6d257a1f

- kind: assertionEdit
- reason: the keys the old parts read are deleted.
- coverage: `packages/apps/commise/features/cooking/src/page/__tests__/pageMessages.test.ts` holds the no-break spaces of the new words.
- reviewer: qse

TEST-CHANGE: `packages/apps/commise/features/cooking/src/__tests__/useCookingSessionScreen.test.tsx` blob=adfa7ebfcdcbfa73e0f5fd2159679d62cf270739

- kind: assertionEdit
- reason: the live region words end (KTD17); a move is counted in `moves`.
- coverage: this file.
- reviewer: qse

TEST-CHANGE: `packages/apps/commise/features/cooking/src/ingredients/__tests__/useCookingIngredientsPanel.test.tsx` blob=e8f15d8af4c8bd2b5cf385f7b1e2f6feea00f133

- kind: assertionEdit
- reason: the scale note is its words; its open button ends.
- coverage: this file, with the exact words in both bands.
- reviewer: qse

TEST-CHANGE: `packages/apps/commise/features/cooking/src/page/__tests__/CookingHeading.test.tsx` blob=4c1438371d042f77da6c39f910e5c13e4776850d

- kind: assertionEdit
- reason: the place is plain text in this slice; its press returns with the step list.
- coverage: this file.
- reviewer: qse

TEST-CHANGE: `packages/apps/commise/features/cooking/src/page/__tests__/CookingHeading.native.test.tsx` blob=f9f7c6012691c7dd1972732f9445ac295bc58075

- kind: assertionEdit
- reason: the place is plain text in this slice; its press returns with the step list.
- coverage: this file.
- reviewer: qse

TEST-CHANGE: `packages/apps/commise/features/cooking/tests/__integration__/useCookingSessionScreen.integration.test.tsx` blob=3ad7bdc8eb15542e5c052897ff413d6f074f56a3

- kind: assertionEdit
- reason: the live region words end (KTD17).
- coverage: this file, on `moves`.
- reviewer: qse

TEST-CHANGE: `packages/apps/commise/features/cooking/tests/__integration__/useCookingSessionDock.integration.test.tsx` blob=1be26375aa9f030868d5b269c3549ba6897ec28a

- kind: assertionEdit
- reason: the dock hook asks for the focus after a move.
- coverage: this file, with the new rows for it.
- reviewer: qse

TEST-CHANGE: `packages/apps/commise/features/cooking/tests/__integration__/useCookingAlarm.integration.test.tsx` blob=6988649503a47e3fc3608bdee22bfc592dab97d7

- kind: assertionEdit
- reason: only the new input of the hook.
- coverage: this file.
- reviewer: qse

TEST-CHANGE: `packages/apps/commise/features/cooking/tests/__integration__/useCookingSession.integration.test.tsx` blob=845e0c7f72d3a6eb1c576f237e6bf8d8b71155df

- kind: assertionEdit
- reason: the forward button says "Next step" also when every line is ticked (R48).
- coverage: this file.
- reviewer: qse

TEST-CHANGE: `packages/apps/commise/mobile/.maestro/cooking/cookingModeFlow.yaml` blob=7e1b3756f6460fe69834c6e5948089383de40842

- kind: assertionEdit
- reason: the line count and the ticked summary end; a tick is read from the box.
- coverage: this flow.
- reviewer: qse

TEST-CHANGE: `packages/apps/commise/mobile/.maestro/cooking/cookingIngredients.yaml` blob=8ec6a7a347f1e8eaa84daceb4e5046ee38a2eb3c

- kind: assertionEdit
- reason: the ticked summary ends; the column starts at 1024.
- coverage: this flow.
- reviewer: qse

TEST-CHANGE: `packages/apps/commise/ui/src/lineFit/__tests__/webLineFit.test.ts` blob=bf8c7a4018e944fd13566653159a9ab3185b83e2

- kind: assertionEdit
- reason: `stepDownStyle` is deleted: text is never made smaller (R36).
- coverage: the other rows of this file.
- reviewer: qse

TEST-CHANGE: `packages/apps/commise/web/tests/e2e/cookingMode.spec.ts` blob=94e756781bd119ffe93454d939048ee0a4cf459e

- kind: assertionEdit
- reason: the preview rows end (R2), focus follows a move (KTD17), Next is wider than Back (R48).
- coverage: this file, with rows for a new step at its top and the coming steps sideways.
- reviewer: qse

TEST-CHANGE: `packages/apps/commise/web/tests/e2e/cookingLargeText.spec.ts` blob=2f1513df3754159afb29fe53b3a38cfa623148c1

- kind: assertionEdit
- reason: "Up next" is replaced by the coming steps; a box has its own column, so later lines start under the first.
- coverage: this file.
- reviewer: qse

TEST-CHANGE: `packages/apps/commise/web/tests/e2e/cookingSnackbarColumn.spec.ts` blob=5135df13bc55c481f202e8b1b23e865c652ba6e7

- kind: assertionEdit
- reason: the step column ends where the ingredients column starts, and the column is on the right.
- coverage: this file.
- reviewer: qse

TEST-CHANGE: `packages/tools/repoGuards/__tests__/maestroCookingStepLabel.test.ts` blob=84f9455d7847654df257ec75e0a0040c2aa27bba

- kind: assertionEdit
- reason: the "Line n of m" copy ends, so its kind is removed.
- coverage: this file, which still refuses a typed place with a plain space.
- reviewer: qse

TEST-CHANGE: `packages/tools/repoGuards/__tests__/patternRegister.test.ts` blob=65b56cafb81cd012ba239e468b3558c719b1d787

- kind: assertionEdit
- reason: the entries of deleted files are removed.
- coverage: this file.
- reviewer: qse

TEST-CHANGE: `packages/apps/commise/features/cooking/src/__tests__/CookingLineText.test.tsx` blob=absent

- kind: delete
- reason: `CookingLineText` is deleted; its words are `StepWords`, which measures in the role its row gives it.
- coverage: `packages/apps/commise/features/cooking/src/page/__tests__/stepParts.test.tsx` and `packages/apps/commise/features/cooking/src/page/__tests__/stepParts.native.test.tsx`: "breaks a word that the row beside the box cannot hold" and "measures its words in the face and size it draws them in".
- reviewer: qse
