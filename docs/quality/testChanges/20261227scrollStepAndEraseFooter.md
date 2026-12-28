# Test change: the scroll step, the erase dialog and its footer (573-T1)

One record for the whole PR. Each block below is one changed test or flow file.

## The erase dialog's busy line and error line leave the footer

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

## The register entry for the show-once hook

TEST-CHANGE: `packages/tools/repoGuards/__tests__/patternRegister.test.ts`

- kind: specialCase
- reason: The guard lists every module outside the component catalogue that reaches for a ref API, each with a verdict.
  The show-once hook `useNearestOnFirstLayout.native.ts` holds one `useRef`, the node of the element that shows itself. The
  field reveal host measures that native node, which has no declarative form. One REF_MODULES entry with a
  `sanctioned` verdict and its reason was added, in the same shape as `useRevealedField.native.ts`. No assertion
  changed.
- coverage: `useNearestOnFirstLayout.native.test.tsx`, which asks once, asks nothing on a re-render and releases on
  unmount. Its red run is commit 0b124eb5b, where all rows failed before the hook existed.
- reviewer: qse

## The other rows of the erase dialog test

TEST-CHANGE: `packages/apps/commise/features/account/src/danger/__tests__/AccountEraseDialog.native.test.tsx`

- kind: assertionEdit
- reason: The buttons left the scrolling body. The row that held the phrase field and both buttons in the keyboard
  avoider and in a region whose first tap lands is now two checks: the field is in that region, and the buttons are in the
  avoider. The row that held the buttons inside the scroller was replaced by the pinned-footer group (the field is in
  the scrolling body, the buttons are outside it). The colour rows are unchanged.
- coverage: `AccountEraseDialogFooter.native.test.tsx` (the buttons move into the scroller on a low card and back, the
  field stays the same node) and `DialogFooterMove.native.test.tsx` (rows F1 to F12). The first tap on Erase with the
  keyboard up is proved on the device by `accountErasure`, because Maestro does not retry a tap.
- reviewer: qse

## The scroll-tap guard, split by subject

TEST-CHANGE: `packages/tools/repoGuards/__tests__/maestroScrollThenTap.test.ts`
TEST-CHANGE: `packages/tools/repoGuards/__tests__/maestroSharedScrollStep.test.ts`
TEST-CHANGE: `packages/tools/repoGuards/__tests__/maestroScrollPins.test.ts`

- kind: assertionEdit
- reason: The file grew to 1634 lines and held three subjects. It is now three files (scroll-tap pairs and settle rules; the
  shared step's rules; the scroll pins), moved with the same titles (126 before, 126 after the move commit). The two rows
  "has one swipe block, for a downward step with the tab bar on screen" and "swipes once, never in a loop, and asserts the
  target is still visible afterwards" were rewritten for the step's two lift blocks (default and `TALL_LIFT`), the pin
  rows for the two erase flows follow the footer id (`dialogFooter` replaces Cancel as the chrome), and two rows pin the
  header fixture's order (visible, then not below the scroller). The constants two files read moved to
  `maestroFlowYaml.ts`.
- coverage: the same files. Each rewritten row failed first against the old step or the old flow, and the pin rows were
  red before the flows named the footer (commit 80865bf65).
- reviewer: qse

## The flows

TEST-CHANGE: `packages/apps/commise/mobile/.maestro/accountErasure.yaml`
TEST-CHANGE: `packages/apps/commise/mobile/.maestro/accountDangerZone.yaml`

- kind: assertionEdit
- reason: `pressKey: Enter` goes from accountErasure because the buttons are pinned above the keyboard. A plain assert on
  the election heading (accountErasure) and on the "not the same as closing" line and the phrase field (accountDangerZone)
  became a scroll followed by an assert, which fails if the element never appears. The shared step before Cancel goes
  because Cancel is in the footer. The phrase field's scroll and assert are anchored `above` the footer box
  (`dialogFooter`) and not above Cancel: at the largest text Cancel sits under Erase, so a field under the Erase button
  passed. That proves the field's top only; the typed phrase opening the gate is the proof of the tap.
- coverage: `maestroScrollPins.test.ts` ("accountErasure.yaml pins the scroll before its footer assert" and
  "accountDangerZone.yaml pins the scroll before its footer assert", and the rows that remove the `above` or the centring)
  and the device runs of both flows at the pushed head.
- reviewer: qse

TEST-CHANGE: `packages/apps/commise/mobile/.maestro/recipes/delete.yaml`

- kind: assertionEdit
- reason: The signed-in free owner has four recipes (the three seeded ones and the draft the per-flow reset spares), so the
  count read before the delete is four and the count after it is three. The wait before the delete is new.
- coverage: `listDetail` asserts the same four, and the delete flow reads three only if the delete reached the service.
- reviewer: qse

TEST-CHANGE: `packages/apps/commise/mobile/.maestro/recipes/pasteMatchChoose.yaml`

- kind: assertionEdit
- reason: Three plain waits ("Paste a list", the options, the next open line) became scrolls followed by asserts, because
  at the largest text each sits below the fold. The first assert is two-sided: above the footer Preview and below
  `pinnedHeaderScroller`.
- coverage: `maestroScrollPins.test.ts`, "recipes/pasteMatchChoose.yaml pins the scroll before its footer assert", and the
  paste proof rows; the device runs of the flow at the largest text.
- reviewer: qse

## The web spec for the erase dialog

TEST-CHANGE: `packages/apps/commise/web/tests/e2e/accountDangerZone.spec.ts`

- kind: assertionEdit
- reason: The assert that found the scrolling box by its class (`overflow-y-auto`, through an XPath) and read its
  scroll height is replaced by what a person sees. With the phrase field scrolled into view it is whole and the warning is
  not in the viewport at all. With the warning scrolled into view the field is not whole. Cancel and "Erase my data" are
  whole each time. No class and no path into the markup.
- coverage: the same two tests (the 640 x 360 window and the 320 px width), run locally against the foot as it is now,
  which is the last item of the scroller, `sticky` while pinned. Red in both windows with the foot never sticky (the
  buttons scroll away, `toBeInViewport` fails) and with the scroll padding removed (the field is scrolled to the foot
  and its bottom lies 32 to 36 px below the foot's top, the box comparison fails). The sources were restored.
- reviewer: qse
