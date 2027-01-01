# Test change: the editor and sign-in frames use the ScrollHost's reveal (0014-U3)

The phone flow waits for the row "Messages at the bottom of a phone screen: #823" of the wrap-up task T-042
(`specs/008-cooking-mode/tasks.md`, on main). The flow comes with the lists and runs on both phones before they merge.

The reveal host moved from the two screens into `ScrollHost`, so their mocks of `useFieldRevealHost` saw nothing. These
blocks record the two files that lose a row.

TEST-CHANGE: `packages/apps/commise/features/recipes/src/editor/__tests__/RecipeEditorView.native.test.tsx` blob=53f50f244d5cee1e5850d7e6854e22ba9ca32366

- kind: delete
- reason: The row about the late-mounted scroller read a mock that the screen no longer calls. `layOut()` now reports on
  the real scroller, and the title row waits for the real measure with the same assertion.
- coverage: `ScrollHostSnackbar.native.test.tsx`, the row about a scroller that mounted after the first render. In this
  file, the two rows about the scroller's end, with the keyboard closed and open. Both failed with `<ScrollEnd />`
  removed. The `pinnedHeaderScroller` row also asserts that the scroller holds the sections.
  The two #793 rows now count the `ScrollHost` handlers the editor calls. That the host passes them to the reveal is in
  `ScrollHostSnackbar.native.test.tsx`, which failed with the two calls removed.
- reviewer: qse

TEST-CHANGE: `packages/apps/commise/mobile/tests/components/AuthScreenFrame.native.test.tsx` blob=202b1d3fddb7ea094d927fd91c71861f3e2015c8

- kind: delete
- reason: The row "hands a focused field to a real reveal host, not the Null Object" read a mock that the screen no
  longer calls. The last-child row now asserts where `ScrollEnd` is.
- coverage: In this file, "measures against the scroll" writes its offset only through a real host, and it failed with
  `<ScrollEnd />` removed. `ScrollEnd.native.test.tsx` proves the drawn space: its height and `aria-hidden`, and nothing
  when there is no space and no room. "draws nothing" failed with a zero-height room box.
- reviewer: qse
