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

TEST-CHANGE: `packages/apps/commise/ui/src/tokens/__tests__/nativeElevation.test.ts` blob=839111a3de1ac8f61b38c4a46a674bce163a1a28

- kind: assertionEdit
- reason: up is listed with Android elevation 0, because elevation cannot cast upwards; native draws it as boxShadow.
- coverage: this file. Red when an Android level changes.
- reviewer: qse
