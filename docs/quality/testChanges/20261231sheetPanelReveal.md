# Test change: the sheet's scroll region hosts the field reveal

TEST-CHANGE: `packages/apps/commise/ui/src/sheet/__tests__/BottomSheetPanelTarget.native.test.tsx` blob=34c3d348c598b5dc5fc30e35b8e2897a9bc43f93

- kind: assertionEdit
- reason: the panel now hosts the field reveal for every request, so the rows "nothing scrolls, nothing is measured" describe removed behaviour. Each kind now asserts where the host scrolls a field below the fold, and that the keyboard stays.
- coverage: this file. Red when the host's scroll call is dropped.
- reviewer: qse
