# Test change: the recipe editor's title bar leaves for an Android keyboard

TEST-CHANGE: `packages/apps/commise/features/recipes/src/editor/__tests__/RecipeEditorView.native.test.tsx` blob=991b4ea0831dac30bf99ec9a82424309b5004e8a

- kind: fixtureEdit
- reason: the stand-in for the keyboard can now open and close under a mounted editor, and the stand-in for the window has a height. No assertion that was there changed.
- coverage: this file. New rows show the conditions for the title bar to leave, its return, and that the field keeps its text and its focus.
- reviewer: qse

TEST-CHANGE: `packages/apps/commise/mobile/.maestro/recipes/landscape.yaml` blob=3f607718d6e7c2c961ade5e1d943c01b3693afe7

- kind: specialCase
- reason: with the phone on its side, the title bar is away while an Android keyboard is up. So the flow closes an open keyboard before it opens the menu in that bar, as a cook does.
- coverage: this flow. After that step it waits for "Saved" in the title bar. If the bar does not come back, the flow fails there. The food list is still checked with the keyboard up.
- reviewer: qse
