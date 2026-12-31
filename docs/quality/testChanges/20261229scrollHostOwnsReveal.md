# Test change: the editor and sign-in frames use the ScrollHost's reveal (0014-U3)

The reveal host moved from the two screens into `ScrollHost`, so their mocks of `useFieldRevealHost` saw nothing. These
blocks record the two files that lose a row.

TEST-CHANGE: `packages/apps/commise/features/recipes/src/editor/__tests__/RecipeEditorView.native.test.tsx` blob=17c22f9a69302783b2d5e784d5d8b3cfee843160

- kind: delete
- reason: The row about the late-mounted scroller read a mock that the screen no longer calls. `layOut()` now reports on
  the real scroller, and the title row waits for the real measure with the same assertion.
- coverage: `ScrollHostSnackbar.native.test.tsx`, the row about a scroller that mounted after the first render. In this
  file, the two rows about the scroller's end, with the keyboard closed and open. Both failed with `<ScrollEnd />`
  removed. The `pinnedHeaderScroller` row also asserts that the scroller holds the sections.
  The two #793 rows now count the `ScrollHost` handlers the editor calls. That the host passes them to the reveal is in
  `ScrollHostSnackbar.native.test.tsx`, which failed with the two calls removed.
- reviewer: qse

TEST-CHANGE: `packages/apps/commise/mobile/tests/components/AuthScreenFrame.native.test.tsx` blob=555e90f5e90fb9cddcc995aab7a156cb9dcc8788

- kind: delete
- reason: The row "hands a focused field to a real reveal host, not the Null Object" read a mock that the screen no
  longer calls. The last-child row now asserts where `ScrollEnd` is.
- coverage: In this file, "measures against the scroll" writes its offset only through a real host, and it failed with
  `<ScrollEnd />` removed. `ScrollEnd.native.test.tsx` proves the drawn space: its height and `aria-hidden`, and nothing
  when there is no space and no room. "draws nothing" failed with a zero-height room box.
- reviewer: qse
