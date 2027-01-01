# Test change: the surface tone and scroller ground `ringing` (0019-P7)

TEST-CHANGE: `packages/apps/commise/ui/src/surfaceTone/__tests__/surfaceTone.test.ts` blob=4988076de8c7ce919db3a18606a2d37a96202b31

- kind: assertionEdit
- reason: the table gets a ringing row (D191), so the closed lists gain it; each new exclusion has its own positive assertion.
- coverage: this file. Red when ringing takes focusRing or ink, or its press moves.
- reviewer: qse

TEST-CHANGE: `packages/apps/commise/ui/src/surfaceTone/__tests__/surfaceToneClass.test.ts` blob=ca612f25c908dd06a4258acb47beeaa077e7f1e2

- kind: assertionEdit
- reason: ringing is a second surface with a ring of its own.
- coverage: this file. Red when a class drifts from its row.
- reviewer: qse

TEST-CHANGE: `packages/apps/commise/ui/src/theme/__tests__/tamaguiThemes.test.ts` blob=6444b8c0447ff5f1047e134e26ddc7c8de76f348

- kind: assertionEdit
- reason: ringing is a second surface with an ink of its own; the last case is retitled and extended.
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

TEST-CHANGE: `packages/tools/repoGuards/__tests__/surfaceContainer.test.ts` blob=4892da33c979f1b49226f0b65036bad2012d8330

- kind: assertionEdit
- reason: ringing is a surface, so a container that paints it must state the tone.
- coverage: this file. Red when a file under apps paints amber round a control without Surface.
- reviewer: qse
