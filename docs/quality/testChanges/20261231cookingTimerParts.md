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

TEST-CHANGE: `packages/apps/commise/ui/src/tokens/__tests__/webTokens.snapshot.test.ts` blob=4a44af0d1672c82f0476e9cc54a11262887aa51b

- kind: assertionEdit
- reason: three new variables for the ringing tone in each theme block, only added lines.
- coverage: this file. Red when any theme line changes.
- reviewer: qse

TEST-CHANGE: `packages/apps/commise/ui/src/surfaceTone/__tests__/pressFill.native.test.tsx` blob=048933f222d537d4f6c57106a51f0d359ce1497f

- kind: assertionEdit
- reason: a paper pill on ringing presses with the paper wash, as on inverse, because the inks differ.
- coverage: this file. Red when a secondary pill on amber takes the amber wash.
- reviewer: qse

TEST-CHANGE: `packages/apps/commise/ui/src/fadingScroller/__tests__/FadingScroller.test.tsx` blob=8cb27b17c7426446acc14cd0dcb655cde6f633c8

- kind: assertionEdit
- reason: one new case for the ringing ground.
- coverage: this file. Red when the area or its fade is not amber.
- reviewer: qse

TEST-CHANGE: `packages/apps/commise/ui/src/fadingScroller/__tests__/FadingScroller.native.test.tsx` blob=d3e3b9decf55dce534f8bf468ea087c51734163c

- kind: assertionEdit
- reason: one new case for the ringing ground, in both themes.
- coverage: this file. Red when the area has no amber fill or grows.
- reviewer: qse

TEST-CHANGE: `packages/tools/repoGuards/__tests__/surfaceContainer.test.ts` blob=8f3b61a74a2ae57d30665dfb9557ee3244bde03f

- kind: assertionEdit
- reason: ringing is a surface, so a container that paints it must state the tone.
- coverage: this file. Red when a file under apps paints amber round a control without Surface.
- reviewer: qse

TEST-CHANGE: `packages/apps/commise/features/cooking/src/page/__tests__/pageLayout.test.ts` blob=96ea2c8c7c5538209339b2adf24412dbca3106f8

- kind: assertionEdit
- reason: the frame also gives the side pads of the timer section, as a typed number in each row.
- coverage: this file, and the row of `timerSectionElement.native.test.tsx` that reads the pad of a tray row at 390 upright and sideways. Red when `section` equals `dock.side` in every room.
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
- reason: staff C11, the generated theme.css holds the six lines of the two new roles.
- coverage: this file, the inline snapshot.
- reviewer: qse
