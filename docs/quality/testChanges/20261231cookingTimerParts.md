# Test change: the surface tone and scroller ground `ringing` (0019-P7)

TEST-CHANGE: `packages/apps/commise/ui/src/surfaceTone/__tests__/surfaceTone.test.ts` blob=38e2724065ae9926dfac376e0668bd6b627ad15a

- kind: assertionEdit
- reason: the table gets a ringing row (D191), so the closed lists gain it. Each new exclusion has its own positive assertion.
- coverage: this file. Red when ringing takes focusRing or ink, or its press moves.
- reviewer: qse

TEST-CHANGE: `packages/apps/commise/ui/src/surfaceTone/__tests__/surfaceToneClass.test.ts` blob=ca612f25c908dd06a4258acb47beeaa077e7f1e2

- kind: assertionEdit
- reason: ringing is a second surface with a ring of its own.
- coverage: this file. Red when a class drifts from its row.
- reviewer: qse

TEST-CHANGE: `packages/apps/commise/ui/src/theme/__tests__/tamaguiThemes.test.ts` blob=6444b8c0447ff5f1047e134e26ddc7c8de76f348

- kind: assertionEdit
- reason: ringing is a second surface with an ink of its own. The last case is retitled and extended.
- coverage: this file. Red when a ringing theme takes the page ink.
- reviewer: qse

TEST-CHANGE: `packages/apps/commise/ui/src/surfaceTone/__tests__/pressFill.native.test.tsx` blob=048933f222d537d4f6c57106a51f0d359ce1497f

- kind: assertionEdit
- reason: a paper pill on ringing presses with the paper wash, as on inverse, because the inks differ.
- coverage: this file. Red when a secondary pill on amber takes the amber wash.
- reviewer: qse

TEST-CHANGE: `packages/apps/commise/ui/src/fadingScroller/__tests__/FadingScroller.test.tsx` blob=3c40d54ce80881a781a68595d9788736ceae0693

- kind: assertionEdit
- reason: one new case for the ringing ground.
- coverage: this file. Red when the area or its fade is not amber.
- reviewer: qse

TEST-CHANGE: `packages/apps/commise/ui/src/fadingScroller/__tests__/FadingScroller.native.test.tsx` blob=fb96bfb313696092b360234f2d7f111748bb5d1d

- kind: assertionEdit
- reason: one new case for the ringing ground, in both themes.
- coverage: this file. Red when the area has no amber fill or grows.
- reviewer: qse

TEST-CHANGE: `packages/tools/repoGuards/__tests__/surfaceContainer.test.ts` blob=8f3b61a74a2ae57d30665dfb9557ee3244bde03f

- kind: assertionEdit
- reason: ringing is a surface, so a container that paints it must state the tone.
- coverage: this file. Red when a file under apps paints amber round a control without Surface.
- reviewer: qse

TEST-CHANGE: `packages/apps/commise/features/cooking/src/page/__tests__/pageLayout.test.ts` blob=96a4f400732e692c589476130a3ce6cc873970c1

- kind: assertionEdit
- reason: the frame also gives the pads of the timer section (side, above, under) and the width of the open section, typed in each row. The section's pads gain the corner, and each room gains the open section's sides and top strip. One room is new (667 by 375).
- coverage: this file, and the row of `timerSectionElement.native.test.tsx` that reads the pad of a tray row at 390 upright and sideways. Red when `section` equals `dock.side` in every room, or an open section's side or strip changes.
- reviewer: qse

TEST-CHANGE: `packages/apps/commise/ui/src/text/__tests__/Text.native.test.tsx` blob=0f5e43aa4c12cb23ea5059b26c0bcf108c1c03f0

- kind: assertionEdit
- reason: staff C11 adds the type roles `timerNameNarrow` and `bodyStrong`.
- coverage: this file. Red when a new role is not set in its token face.
- reviewer: qse

TEST-CHANGE: `packages/apps/commise/ui/src/text/__tests__/scaledType.test.ts` blob=ac96b53ad717e1ae384af4e690f8793f315316be

- kind: assertionEdit
- reason: staff C11, the two new roles grow to the reading ceiling.
- coverage: this file, each new role at every system scale.
- reviewer: qse

TEST-CHANGE: `packages/apps/commise/ui/src/tokens/__tests__/typeRoles.test.ts` blob=72f1e3796c8530874220aec59a802ae5994af897

- kind: assertionEdit
- reason: staff C11, the two new roles and their web names.
- coverage: this file. Red when a role's face, size, weight or leading differs.
- reviewer: qse

TEST-CHANGE: `packages/apps/commise/ui/src/tokens/__tests__/typeScale.test.ts` blob=68c492c46834d77f0102985d4406166743ac0a94

- kind: assertionEdit
- reason: staff C11, the scale rules also hold for the two new roles.
- coverage: this file.
- reviewer: qse

TEST-CHANGE: `packages/apps/commise/ui/src/tokens/__tests__/webTokens.snapshot.test.ts` blob=458e9b3b374c4bd6ad01152a6eb7965b9e7699db

- kind: assertionEdit
- reason: staff C11 and D191. Each theme block of theme.css gains the lines of two type roles and of the ringing tone. Only added lines.
- coverage: this file, the inline snapshot. Red when any theme line changes.
- reviewer: qse

TEST-CHANGE: `packages/apps/commise/features/cooking/src/page/__tests__/pageClassTable.test.ts` blob=5205962a9e6bc165cbae20ca874665a569584a2d

- kind: assertionEdit
- reason: classes for the closed timer bar, its grab bar and the open section. One expectation changed: on a desktop the grab bar stands 16 above the bar (staff's third review, `desktop.png`). It was not set before. The other rows are added.
- coverage: this file. Red when a class of the bar or the open section loses its value in a window.
- reviewer: qse

TEST-CHANGE: `packages/apps/commise/features/cooking/src/timerSection/__tests__/barFit.test.ts` blob=363adb3e2b8634bb53e894161589cc6d50db84eb

- kind: assertionEdit
- reason: the ringing name on a narrow page is set in `timerNameNarrow` (D198), not in body. The count clock is measured at the 16 px it is drawn at.
- coverage: this file. Red when the narrow name takes another role, or the clock is measured at another size.
- reviewer: qse

TEST-CHANGE: `packages/apps/commise/features/cooking/src/timerSection/__tests__/openLayout.test.ts` blob=0afa840e525417edf3275f3eca495ec2e5571804

- kind: assertionEdit
- reason: new rows for the inset of a done row's words. Only added rows.
- coverage: this file. Red when the inset changes on a page.
- reviewer: qse

TEST-CHANGE: `packages/apps/commise/features/cooking/src/timerSection/__tests__/startOffer.test.ts` blob=8720e93071ed8d25cc023be62dee039d6fa66e5d

- kind: assertionEdit
- reason: the started and done offers also give the spoken words. Two new rows hold the lengths that are not said in minutes.
- coverage: this file. Red when an offer loses its spoken words.
- reviewer: qse

TEST-CHANGE: `packages/tools/repoGuards/__tests__/patternRegister.test.ts` blob=e2875e3dd1c686c76d7b0eec0a15717a35e1e3d0

- kind: assertionEdit
- reason: the timer section adds four components of mixed kind (GrabBar, LiveRowLayout, TimerBar, TimerTray) and one ref module, useTimerFocus.native.ts.
- coverage: this file. Red when a listed id is not mixed, a mixed one is not listed, or a ref module is not in the register.
- reviewer: qse

TEST-CHANGE: `packages/apps/commise/features/cooking/src/timerSection/__tests__/sectionView.test.ts` blob=3840332e1a47250f8b886fcc3b6b6b5d78360636

- kind: assertionEdit
- reason: D207. The spoken name of a running or paused bar ends with the drawn count ("2 timers"), not "2 running". A paused timer counts.
- coverage: this file. Red when the spoken name loses the count, or counts only running timers.
- reviewer: qse
