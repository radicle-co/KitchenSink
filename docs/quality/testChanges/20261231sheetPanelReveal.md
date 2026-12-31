# Test change: the sheet's scroll region hosts the field reveal

TEST-CHANGE: `packages/apps/commise/ui/src/sheet/__tests__/BottomSheetPanelTarget.native.test.tsx` blob=bfd90433b136ff585dd9601952e97802f42b91cd

- kind: assertionEdit
- reason: the panel now hosts the field reveal for every request, so the rows "nothing scrolls, nothing is measured" describe removed behaviour. Each kind now asserts where the host scrolls a field below the fold, and that the keyboard stays.
- coverage: this file. Red when the host's scroll call is dropped.
- reviewer: qse
