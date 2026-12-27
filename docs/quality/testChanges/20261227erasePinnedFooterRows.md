# Test change: the erase dialog's busy line and error line leave the footer (573-T1)

TEST-CHANGE: `packages/apps/commise/features/account/src/danger/__tests__/AccountEraseDialog.native.test.tsx`

- kind: delete
- reason: The rows "keeps the busy line outside the scrolling body" and "keeps the error outside the scrolling body" proved
  that the two answer lines sit in the pinned footer. The footer now holds only the two buttons, so that it never changes
  height when an erase is refused, and both lines sit at the end of the content, in the scroller. The rows describe a
  place that is gone, so they are deleted and not rewritten. The doc comments of the pinned-footer and footer-announced
  groups say where the lines are now.
- coverage: `AccountEraseDialogFooter.native.test.tsx`: "draws the busy line under the phrase field, in the scroller, and
  not in the footer", "draws the error under the phrase field, in the scroller, as an alert, and not in the footer", and
  F9 "the footer holds the two buttons and nothing else, with or without an error". The red run is commit 79833638c,
  where all three failed before the dialog changed.
- reviewer: qse
