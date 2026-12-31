# Test change: the sheet's scroll region hosts the field reveal

TEST-CHANGE: `packages/apps/commise/ui/src/sheet/__tests__/BottomSheetPanelTarget.native.test.tsx` blob=ba28f5dc79e74ba18ee734fa16a29de276959a27

- kind: assertionEdit
- reason: the panel now hosts the field reveal for every request, so the rows "nothing scrolls, nothing is measured" describe removed behaviour. Each kind now asserts where the host scrolls a field below the fold, and that the keyboard stays.
- coverage: this file. Red when the host's scroll call is dropped.
- reviewer: qse
