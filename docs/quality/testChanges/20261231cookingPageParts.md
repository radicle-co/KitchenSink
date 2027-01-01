# Test change: the focus ring's recipe list gets the scroller's layer (0019-P5)

TEST-CHANGE: `packages/apps/commise/ui/src/focusRing/__tests__/focusRingClass.test.ts` blob=25b3102aebea956df920b62a789e1b17125a18f1

- kind: assertionEdit
- reason: the list of recipes is closed, and the scroller's ring is a fifth one, `peer`. The row names all five, so a sixth or a lost one still fails.
- coverage: this file. Red when a recipe is added or lost, or when `peer` changes.
- reviewer: qse

TEST-CHANGE: `packages/apps/commise/ui/src/tokens/__tests__/scale.test.ts` blob=2a1b677b5b7ff9d1594b7fc029fa6c5ff02e974c

- kind: assertionEdit
- reason: staff's review of #832 asks for a new elevation level, up, for the dock. The table gains its two layers; the other levels are unchanged.
- coverage: this file. Red when a layer of any level changes, or a level is added or lost.
- reviewer: qse

TEST-CHANGE: `packages/apps/commise/ui/src/tokens/__tests__/webTokens.snapshot.test.ts` blob=540ef508f46aa41a3e66e0aa5bad2a8deb27c3cf

- kind: assertionEdit
- reason: the new level up adds one shadow string and one theme variable. Nothing else in either pin moves.
- coverage: this file. Red when any shadow string or theme line changes.
- reviewer: qse

TEST-CHANGE: `packages/apps/commise/ui/src/tokens/__tests__/nativeElevation.test.ts` blob=661c77b9ff1fa94498cfd8eab1be1dcb894f9205

- kind: assertionEdit
- reason: up is listed with Android elevation 0, because elevation cannot cast upwards; native draws it as boxShadow.
- coverage: this file. Red when an Android level changes.
- reviewer: qse

TEST-CHANGE: `packages/apps/commise/ui/src/fadingScroller/__tests__/edgeBorders.test.ts` blob=eda9c559c1e44c64a7be98552a2b48397233efae

- kind: assertionEdit
- reason: the design replaces the scroller ground paper with readingGround and paperCalm, so the rows name readingGround.
- coverage: this file. Red when an edge takes the wrong area at a shared border.
- reviewer: qse

TEST-CHANGE: `packages/apps/commise/ui/src/fadingScroller/__tests__/lineJoins.test.tsx` blob=4f37526f2db02379fd8a11e42dbbdb550a7112db

- kind: assertionEdit
- reason: the design replaces the scroller ground paper with readingGround and paperCalm, so the rows name readingGround.
- coverage: this file. Red when lines or areas join wrongly.
- reviewer: qse

TEST-CHANGE: `packages/apps/commise/ui/src/fadingScroller/__tests__/nativeGuards.native.test.tsx` blob=75cb18f1c0bf9963bc32e381b6757dbff4691eed

- kind: assertionEdit
- reason: the design replaces the scroller ground paper with readingGround and paperCalm, so the rows name readingGround.
- coverage: this file. Red when a native guard is lost.
- reviewer: qse

TEST-CHANGE: `packages/apps/commise/ui/src/fadingScroller/__tests__/FadingScroller.test.tsx` blob=19021b46a154dfded2f28d73eab5206f8485c2a4

- kind: assertionEdit
- reason: the design replaces the scroller ground paper with readingGround and paperCalm, so the rows name readingGround. The focus ring moved to a layer inside the edge, and the scroll padding is a top value and a foot value that also clears a snackbar.
- coverage: this file. Red when a ground, the ring layer, a padding or a control's cover changes.
- reviewer: qse

TEST-CHANGE: `packages/apps/commise/ui/src/fadingScroller/__tests__/FadingScroller.native.test.tsx` blob=a553600971de00e92983cd6f0544fcc9722ae082

- kind: assertionEdit
- reason: the design replaces the scroller ground paper with readingGround and paperCalm, so the rows name readingGround. Rows are added for a control box and for content that fills the frame.
- coverage: this file. Red when a ground, a control report or the content's growth changes.
- reviewer: qse

TEST-CHANGE: `packages/apps/commise/ui/src/fadingScroller/__tests__/edges.test.ts` blob=ce8d2f728530d5f52b8966c1ec4ebb6e9be1d398

- kind: assertionEdit
- reason: rows are added for an edge inside a control, which draws no fade and no cover (D189).
- coverage: this file. Red when a control's edge draws.
- reviewer: qse
