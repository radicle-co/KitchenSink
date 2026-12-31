# Test change: the sheet's scroll region hosts the field reveal

TEST-CHANGE: `packages/apps/commise/ui/src/sheet/__tests__/BottomSheetPanelTarget.native.test.tsx` blob=7b6ce1f1c9e1c41bfe7d1de58aa380e8a7cbeb5f

- kind: assertionEdit
- reason: the panel now hosts the field reveal for every request, so the rows "nothing scrolls, nothing is measured" describe removed behaviour. Each kind now asserts where the host scrolls a field below the fold, and that the keyboard stays.
- coverage: this file. Red when the host's scroll call is dropped.
- reviewer: qse
