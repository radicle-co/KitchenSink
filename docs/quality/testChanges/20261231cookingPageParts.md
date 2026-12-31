# Test change: the focus ring's recipe list gets the scroller's layer (0019-P5)

TEST-CHANGE: `packages/apps/commise/ui/src/focusRing/__tests__/focusRingClass.test.ts` blob=25b3102aebea956df920b62a789e1b17125a18f1

- kind: assertionEdit
- reason: the list of recipes is closed, and the scroller's ring is a fifth one, `peer`. The row names all five, so a sixth or a lost one still fails.
- coverage: this file. Red when a recipe is added or lost, or when `peer` changes.
- reviewer: qse
