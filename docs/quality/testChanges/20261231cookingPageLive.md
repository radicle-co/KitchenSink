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

TEST-CHANGE: `packages/apps/commise/features/cooking/src/__tests__/CookingScreen.test.tsx` blob=e33c1611f03016ec012867c02fd4cfdfdfcd021b

- kind: assertionEdit
- reason: focus follows a move (KTD17); a ticked line stays (R4); the preview, the line count and Show end.
- coverage: this file and `packages/apps/commise/features/cooking/src/__tests__/CookingScreen.page.test.tsx`. Left out: "closes the ticked lines when Show is pressed again", because Show ends.
- reviewer: qse

TEST-CHANGE: `packages/apps/commise/features/cooking/src/__tests__/CookingScreen.native.test.tsx` blob=8a4e7efe7c032e809adbc618cf1ed282bdaeb026

- kind: assertionEdit
- reason: focus follows a move (KTD17); a ticked line stays (R4); the preview, the line count and Show end.
- coverage: this file and `packages/apps/commise/features/cooking/src/__tests__/CookingScreen.page.native.test.tsx`. Left out: "still moves focus to the new focus line on a tick after that opening", because no tick moves focus.
- reviewer: qse

TEST-CHANGE: `packages/apps/commise/features/cooking/src/__tests__/CookingScreen.ingredients.test.tsx` blob=ce5f9c0f3c119e787cfaa5db3634bb6a6ef0afad

- kind: assertionEdit
- reason: the column starts at 1024 and 62rem; the note has no button.
- coverage: this file, on both sides of the edge.
- reviewer: qse

TEST-CHANGE: `packages/apps/commise/features/cooking/src/__tests__/CookingScreen.ingredients.native.test.tsx` blob=11d18c12387c3c4a2e1f2942c92405cb25fb8678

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

TEST-CHANGE: `packages/apps/commise/features/cooking/src/__tests__/cookingCopy.test.ts` blob=47c658dc8438b26e5adfad6203c73e9d86e394e7

- kind: assertionEdit
- reason: "Start step n" ends; "Next step" stays when all is ticked (R48); Exit comes in the shape the heading takes, with `name`.
- coverage: this file.
- reviewer: qse

TEST-CHANGE: `packages/apps/commise/features/cooking/src/__tests__/messages.test.ts` blob=13ffe68a20b7d1702a4346ae0d96e12a6d257a1f

- kind: assertionEdit
- reason: the keys the old parts read are deleted.
- coverage: `packages/apps/commise/features/cooking/src/page/__tests__/pageMessages.test.ts` holds the no-break spaces of the new words.
- reviewer: qse

TEST-CHANGE: `packages/apps/commise/features/cooking/src/__tests__/useCookingSessionScreen.test.tsx` blob=525ee5c7caf8767428d69fe50ca1b56a3769137b

- kind: assertionEdit
- reason: the live region words end (KTD17); a move is counted in `moves`; `tick` is `toggleLine`; a new row: Cook it again has no glyph (D202).
- coverage: this file.
- reviewer: qse

TEST-CHANGE: `packages/apps/commise/features/cooking/src/ingredients/__tests__/useCookingIngredientsPanel.test.tsx` blob=5760c6341711c5cfd3cc0596d0551641d1778076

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

TEST-CHANGE: `packages/apps/commise/features/cooking/tests/__integration__/useCookingSessionScreen.integration.test.tsx` blob=371dcb5a96e7fa66440a5d474c3dee856f5e5a89

- kind: assertionEdit
- reason: the live region words end (KTD17); `tick` is `toggleLine`.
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

TEST-CHANGE: `packages/apps/commise/features/cooking/tests/__integration__/useCookingSession.integration.test.tsx` blob=0eb5ee7c5f74262bf6761a505581fae1a615e4f8

- kind: assertionEdit
- reason: the counts, the focus place and "every line ticked" leave the session hook, which no screen reads; `isTicked` says the same of each line. `tick` and `untick` are `toggleLine`: the row for a command queued behind Next now ticks line 0 in an earlier press and then sends Next and three toggles from one render, with the old expectation.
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

TEST-CHANGE: `packages/apps/commise/web/tests/e2e/cookingMode.spec.ts` blob=3b472b73b587d7a13b60b983c19f03c3a422e822

- kind: assertionEdit
- reason: the preview rows end (R2), focus follows a move (KTD17), Next is wider than Back (R48); the row that lined Done up with its button is deleted, because Done is centred and the button fills the dock.
- coverage: this file, with rows for a new step at its top and the coming steps sideways. The 200% row sets the browser text size before the page opens and checks the root is 32px, because the page reads its width in rem; the sideways rows find the coming steps by their words, one visible, because the column is a named region only where it scrolls.
- reviewer: qse

TEST-CHANGE: `packages/apps/commise/web/tests/e2e/cookingLargeText.spec.ts` blob=ab54a6460a3307048db32ad0f9ff855d3f67e2c2

- kind: assertionEdit
- reason: "Up next" is replaced by the coming steps; a box has its own column, so later lines start under the first. The browser text size is set before the page opens and checked on the root. At 200% "temperature" breaks at a hyphen at full size (R36), and so does the long word on the current line at 360; the coming line keeps it whole. The checked paragraphs are the visible ones of the page but the place in the top bar, whose spoken form is hidden, and they hold the coming long words. The place is left out by `Step`, any space and a digit, because it is written with a no-break space; the coming line at 360 is found by the plain word, which the runner compares without soft hyphens.
- coverage: this file.
- reviewer: qse

TEST-CHANGE: `packages/apps/commise/web/tests/e2e/cookingSnackbarColumn.spec.ts` blob=62dfd6d661b9b70cfc32eec0c73475dee8d03841

- kind: assertionEdit
- reason: the step column ends where the ingredients column starts, and the column is on the right.
- coverage: this file.
- reviewer: qse

TEST-CHANGE: `packages/tools/repoGuards/__tests__/maestroCookingStepLabel.test.ts` blob=84f9455d7847654df257ec75e0a0040c2aa27bba

- kind: assertionEdit
- reason: the "Line n of m" copy ends, so its kind is removed.
- coverage: this file, which still refuses a typed place with a plain space.
- reviewer: qse

TEST-CHANGE: `packages/tools/repoGuards/__tests__/patternRegister.test.ts` blob=78e7e51cc23a9edbb519104e3a8b4c239e7dff9a

- kind: assertionEdit
- reason: the entries of deleted files are removed, and `page/CookingEnd` joins `REF_SITES` (its title is a screen-reader focus target).
- coverage: this file.
- reviewer: qse

TEST-CHANGE: `packages/apps/commise/features/cooking/src/__tests__/CookingLineText.test.tsx` blob=absent

- kind: delete
- reason: `CookingLineText` is deleted; its words are `StepWords`, which measures in the role its row gives it.
- coverage: `packages/apps/commise/features/cooking/src/page/__tests__/stepParts.test.tsx` and `packages/apps/commise/features/cooking/src/page/__tests__/stepParts.native.test.tsx`: "breaks a word that the row beside the box cannot hold" and "measures its words in the face and size it draws them in".
- reviewer: qse

TEST-CHANGE: `packages/apps/commise/features/cooking/src/__tests__/cookingLayout.test.ts` blob=absent

- kind: delete
- reason: its one row held the 480 notice column, which the notices no longer have (D203).
- coverage: none: the constant is deleted; the notices stand in the end page's column, held by `packages/apps/commise/features/cooking/src/__tests__/CookingScreen.notice.test.tsx`.
- reviewer: qse

TEST-CHANGE: `packages/apps/commise/features/cooking/src/__tests__/CookingStateNotice.test.tsx` blob=5715ec82c72cd4af5eca4b97c3dff51b5a6039d0

- kind: assertionEdit
- reason: the notice is the end page's words said as an alert (R33, D203): its rows on buttons inside it and on 480 go.
- coverage: this file, and the two `CookingScreen.notice` files for Exit, the look and the focus.
- reviewer: qse

TEST-CHANGE: `packages/apps/commise/features/cooking/src/__tests__/CookingStateNotice.native.test.tsx` blob=4eb374bbbb8b26535cde34086b268624bce794ac

- kind: assertionEdit
- reason: the notice is the end page's words said as an alert (R33, D203): its rows on buttons inside it and on 480 go.
- coverage: this file, and the two `CookingScreen.notice` files for Exit, the look and the focus.
- reviewer: qse

TEST-CHANGE: `packages/apps/commise/features/cooking/src/__tests__/cookingEntryView.test.ts` blob=127e21fb1871e851345a6568963ba24665d2ed50

- kind: assertionEdit
- reason: the notice actions carry no glyph (D203).
- coverage: this file: the whole `toEqual` stays.
- reviewer: qse

TEST-CHANGE: `packages/apps/commise/features/cooking/src/__tests__/screenState.test.ts` blob=69a74678155a9558bc00efd545ec8ac9cca1a31a

- kind: assertionEdit
- reason: `cookingSessionStateOf` is deleted: the screens ask `session.status`.
- coverage: `packages/apps/commise/features/cooking/src/__tests__/CookingScreen.page.test.tsx` and `packages/apps/commise/features/cooking/src/__tests__/CookingScreen.page.native.test.tsx`.
- reviewer: qse

TEST-CHANGE: `packages/apps/commise/features/cooking/src/page/__tests__/pageView.test.ts` blob=bdc607ddaa6db4c8d337e47fa078dd9a0d764b55

- kind: assertionEdit
- reason: the view draws only a step; Done is the screen's test. The first line of a step takes the focus (R42).
- coverage: `packages/apps/commise/features/cooking/src/__tests__/CookingScreen.page.test.tsx` and `packages/apps/commise/features/cooking/src/__tests__/CookingScreen.page.native.test.tsx`.
- reviewer: qse

TEST-CHANGE: `packages/apps/commise/features/cooking/src/page/__tests__/end.native.test.tsx` blob=51dc602d6fbe0761658965d979741178e276bd11

- kind: assertionEdit
- reason: the dock asks for the title's focus, so the part no longer takes it on mount.
- coverage: this file and `packages/apps/commise/features/cooking/src/__tests__/CookingScreen.page.native.test.tsx`: one event after Finish.
- reviewer: qse

TEST-CHANGE: `packages/apps/commise/web/tests/components/cooking/CookingRoute.test.tsx` blob=e2da21684f6c63f0af93debaf67a924ccd18c3cb

- kind: assertionEdit
- reason: the forward button has no "Start step n"; the Ingredients button is drawn on a phone only, so the rows that open it set a phone width.
- coverage: this file.
- reviewer: qse

TEST-CHANGE: `packages/apps/commise/mobile/tests/screens/CookingModeScreen.native.test.tsx` blob=eae9096993ee5e7697a0b32ddf0b8c3562f84e7c

- kind: assertionEdit
- reason: the forward button has no "Start step n"; the place is written in full only where there is room, so the file gives the window a phone's size.
- coverage: this file.
- reviewer: qse

TEST-CHANGE: `packages/apps/commise/features/cooking/src/__tests__/doneSettle.test.ts` blob=3824169a5563116da60ecfb76f4a0c1f55024a72

- kind: assertionEdit
- reason: leaving Done starts the wait too, so the second tap of a double tap on "Cook it again" cannot leave; a screen that opens on a step still never waits.
- coverage: this file and `packages/apps/commise/features/cooking/src/__tests__/CookingScreen.page.test.tsx`.
- reviewer: qse

TEST-CHANGE: `packages/apps/commise/features/cooking/tests/__integration__/useCookingSession.native.integration.test.tsx` blob=2f4522f3f2933a4835b842ac3320df9bde92fd51

- kind: assertionEdit
- reason: `tick` is `toggleLine`.
- coverage: this file.
- reviewer: qse

TEST-CHANGE: `packages/shared/cooking/src/__tests__/place.test.ts` blob=500bb4003eb4cced7e5915f841aca2e909a178c5

- kind: assertionEdit
- reason: `linePlace` and its error are deleted: no screen counts lines (R4).
- coverage: none needed, the behaviour ends; this file keeps `stepPlace`.
- reviewer: qse

TEST-CHANGE: `packages/shared/cooking/tests/stepModel.integration.test.ts` blob=9634af2b3281cd632b9f27e851fdaea1a513caf8

- kind: assertionEdit
- reason: `linePlace` is deleted; the one-line row only asked for it.
- coverage: this file keeps the split lines.
- reviewer: qse

TEST-CHANGE: `packages/shared/cooking/tests/stepWalk.integration.test.ts` blob=fa29be73aaf25ef91485743ad20398ec64e447e6

- kind: assertionEdit
- reason: `linePlace` is deleted.
- coverage: this file keeps the focus index of every line.
- reviewer: qse

TEST-CHANGE: `packages/apps/commise/ui/src/tokens/__tests__/nativeElevation.test.ts` blob=4915e5a27203433479eeb461928c1fcc318c4db6

- kind: assertionEdit
- reason: the level `edge` joins the elevation table for the raised button (D202, staff on point 2).
- coverage: this file, with the row of the new level.
- reviewer: qse

TEST-CHANGE: `packages/apps/commise/ui/src/tokens/__tests__/scale.test.ts` blob=d45d434ab7fdc2c726514a0948c8e845486165d5

- kind: assertionEdit
- reason: the level `edge` joins the elevation table for the raised button (D202, staff on point 2).
- coverage: this file, with the row of the new level.
- reviewer: qse

TEST-CHANGE: `packages/apps/commise/ui/src/tokens/__tests__/webTokens.snapshot.test.ts` blob=968db3153abc3facf11f921f809af80fd5dd5f59

- kind: assertionEdit
- reason: the level `edge` joins the elevation table for the raised button (D202, staff on point 2).
- coverage: this file, with the row of the new level.
- reviewer: qse

TEST-CHANGE: `packages/apps/commise/ui/src/tokens/__fixtures__/redesignValues.ts` blob=6423aa5899015ab16dbb395cde3d809f95ea6f50

- kind: assertionEdit
- reason: the level `edge` joins the elevation table for the raised button (D202, staff on point 2).
- coverage: this file, with the row of the new level.
- reviewer: qse

TEST-CHANGE: `packages/apps/commise/ui/src/theme/__tests__/tamaguiThemes.test.ts` blob=4cb5fb36676db414fd85be68f27de0b7df2e952a

- kind: assertionEdit
- reason: the level `edge` joins the elevation table for the raised button (D202, staff on point 2).
- coverage: this file, with the row of the new level.
- reviewer: qse

TEST-CHANGE: `packages/apps/commise/ui/src/button/__tests__/surfaceClass.test.ts` blob=17706ba0192706b2540af5e346cd188de4f70086

- kind: assertionEdit
- reason: `raised` casts `edge` in the place of `sm` (D202); `soft` casts no shadow at all.
- coverage: this file.
- reviewer: qse

TEST-CHANGE: `packages/apps/commise/ui/src/button/__tests__/Button.native.test.tsx` blob=a781d66264ade31f8556f8d5d998c48eba01d975

- kind: assertionEdit
- reason: `raised` casts `edge` in the place of `sm` (D202); `soft` casts no shadow at all.
- coverage: this file.
- reviewer: qse

TEST-CHANGE: `packages/apps/commise/ui/src/button/__tests__/shortButtonLabels.test.ts` blob=19fd7ce33fc20adb4449d79eeb08c6ceb0f84540

- kind: assertionEdit
- reason: the register row of cooking's `done.backToRecipeShort` was missing, so the row over the register failed.
- coverage: this file, which measures the label.
- reviewer: qse

TEST-CHANGE: `packages/apps/commise/features/cooking/src/page/__tests__/pageClassTable.test.ts` blob=8a4823b8c9af69284dcdc06f8ef00aa71c92fb1f

- kind: assertionEdit
- reason: two sideways rows go from 16 to 24 (D203); the file comes from #832.
- coverage: this file.
- reviewer: qse

TEST-CHANGE: `packages/tools/repoGuards/__tests__/oneFileOneThing.test.ts` blob=a1bd2eaa5d733c135dc1de80c3cc050113e32c08

- kind: assertionEdit
- reason: the count of classes in shared/cooking/src/errors.ts goes from 4 to 3: `InvalidLineIndexError` is deleted.
- coverage: this file.
- reviewer: qse

TEST-CHANGE: `packages/apps/commise/features/cooking/src/page/__tests__/pageLayout.test.ts` blob=4db23a1e89b0f88b6ffb0ce2584cd0455f85cf8c

- kind: assertionEdit
- reason: new rows for the ground behind the dock (D202). Three answers changed with D203: the small pad sideways (16 to 24), the two text widths (812 to 796), the two coming widths (272 to 271, 205 to 204, less the 1 px line), and what `behindDock` answers.
- coverage: this file.
- reviewer: qse
