# Test change: the erase dialog waits for the whole recipe list

TEST-CHANGE: `packages/clients/recipe-service/src/__tests__/hooks.queries.test.ts`

- kind: delete
- reason: the owner-list read answers one state (loading, failed or complete), so the rows compare that whole result. The row for a failure in the middle of the pager is deleted: it had the same set-up and state as the row that proves the pager stops.
- coverage: this file. With `data` left out of the pager effect, the three-page row fails. The row that proves the pager stops covers the deleted one.
- reviewer: qse

TEST-CHANGE: `packages/clients/recipe-service/src/__tests__/queries.test.ts`

- kind: assertionEdit
- reason: the infinite list query now passes its cancel signal to the request.
- coverage: this test, and both "re-read that was running at the close" rows in `packages/apps/commise/web/src/components/auth/__tests__/accountEraseReads.test.tsx` and `packages/apps/commise/mobile/tests/screens/AccountDangerZoneReads.native.test.tsx`, which fail when the query function does not read the signal.
- reviewer: qse

TEST-CHANGE: `packages/apps/commise/features/account/src/__tests__/erasure.test.ts`

- kind: delete
- reason: the two predicates and two selectors are replaced by one rule that gives each recipe one place, so their cases are deleted with them.
- coverage: the table of places in the same file has a row for each old case (public published, private, drafts, private food true, false and absent), one for input order and one for no group.
- reviewer: qse

TEST-CHANGE: `packages/apps/commise/features/account/src/danger/__tests__/useAccountEraseFlow.test.tsx`

- kind: assertionEdit
- reason: the flow takes the read state instead of separate yes or no values, and confirm refuses a wrong phrase or an unfinished read.
- coverage: this file. On the previous flow all of its new rows fail. With the in-flight condition removed from `canConfirm`, the submitting row fails.
- reviewer: qse

TEST-CHANGE: `packages/apps/commise/features/account/src/danger/__tests__/AccountEraseDialog.test.tsx`

- kind: assertionEdit
- reason: the dialog takes the read state and no longer checks the phrase itself. A group of one private-food recipe now has the singular sentence. The measured box now holds the waiting line and the buttons, so two helpers go one level up; no expected value changes, and one new row fails when the buttons alone are measured.
- coverage: this file, and the phrase rule in the flow test. With a spoken region that is drawn only when it has text, the row for both empty regions fails.
- reviewer: qse

TEST-CHANGE: `packages/apps/commise/features/account/src/danger/__tests__/AccountEraseDialog.native.test.tsx`

- kind: assertionEdit
- reason: the same change as the web dialog test.
- coverage: this file, `AccountEraseDialogWaitHint.native.test.tsx` and the phrase rule in the flow test.
- reviewer: qse

TEST-CHANGE: `packages/apps/commise/mobile/tests/screens/AccountDangerZone.native.test.tsx`

- kind: assertionEdit
- reason: set-up only. The doubled read answers the new state, with recipes from the shared fixture. No expected value changes.
- coverage: this test, and the read itself in `packages/apps/commise/web/src/components/auth/__tests__/accountEraseReads.test.tsx` and `packages/apps/commise/mobile/tests/screens/AccountDangerZoneReads.native.test.tsx`.
- reviewer: qse

TEST-CHANGE: `packages/apps/commise/mobile/tests/screens/ProfileScreen.native.test.tsx`

- kind: assertionEdit
- reason: set-up only. The doubled read answers the new state. No expected value changes.
- coverage: this test, and the read itself in `packages/apps/commise/web/src/components/auth/__tests__/accountEraseReads.test.tsx` and `packages/apps/commise/mobile/tests/screens/AccountDangerZoneReads.native.test.tsx`.
- reviewer: qse

TEST-CHANGE: `packages/apps/commise/mobile/tests/screens/AppRoot.recipeTap.native.test.tsx`

- kind: assertionEdit
- reason: set-up only. The doubled read answers the new state. No expected value changes.
- coverage: this test, and the read itself in `packages/apps/commise/web/src/components/auth/__tests__/accountEraseReads.test.tsx` and `packages/apps/commise/mobile/tests/screens/AccountDangerZoneReads.native.test.tsx`.
- reviewer: qse

TEST-CHANGE: `packages/apps/commise/web/src/components/auth/__tests__/AccountEraseForm.test.tsx`

- kind: assertionEdit
- reason: set-up only. The doubled read answers the new state. No expected value changes.
- coverage: this test, and the read itself in `packages/apps/commise/web/src/components/auth/__tests__/accountEraseReads.test.tsx` and `packages/apps/commise/mobile/tests/screens/AccountDangerZoneReads.native.test.tsx`.
- reviewer: qse

TEST-CHANGE: `packages/apps/commise/web/src/components/app/__tests__/searchShortcut.test.tsx`

- kind: assertionEdit
- reason: set-up only. The doubled read answers the new state. No expected value changes.
- coverage: this test, and the read itself in `packages/apps/commise/web/src/components/auth/__tests__/accountEraseReads.test.tsx` and `packages/apps/commise/mobile/tests/screens/AccountDangerZoneReads.native.test.tsx`.
- reviewer: qse

TEST-CHANGE: `packages/apps/commise/mobile/.maestro/accountDangerZone.yaml`

- kind: loosen
- reason: the dialog gets more rows, so the scroll to the phrase field is longer and its time limit goes from 20 to 40 s.
- coverage: the flow itself; the asserts after the scroll are unchanged.
- reviewer: qse

TEST-CHANGE: `packages/apps/commise/mobile/.maestro/accountErasure.yaml`

- kind: loosen
- reason: the dialog gets more rows, so the scroll to the phrase field is longer and its time limit goes from 20 to 40 s.
- coverage: the flow itself; the asserts after the scroll are unchanged.
- reviewer: qse

TEST-CHANGE: `packages/tools/repoGuards/__tests__/maestroScrollPins.test.ts`

- kind: assertionEdit
- reason: the row that drops the centring line matches the new limit in the two flows.
- coverage: this row: it still fails when the replacement finds nothing.
- reviewer: qse

TEST-CHANGE: `packages/apps/commise/features/account/src/danger/__tests__/AccountEraseDialogFooter.native.test.tsx`

- kind: assertionEdit
- reason: the dialog takes the read state. Rows are added for the waiting line in the footer and the one spoken region.
- coverage: this file. The other expected values are unchanged.
- reviewer: qse

TEST-CHANGE: `packages/apps/commise/features/account/src/danger/__tests__/AccountEraseDialogReveal.native.test.tsx`

- kind: assertionEdit
- reason: set-up only. The dialog takes the read state. No expected value changes.
- coverage: this file.
- reviewer: qse

TEST-CHANGE: `packages/apps/commise/ui/src/testing/windowSnackbar.tsx`

- kind: loosen
- reason: the helper counts only the status elements beside the snackbar region, because a dialog can hold status regions of its own. It also requires the region to be a child of the window.
- coverage: `src/testing/__tests__/windowSnackbar.test.tsx`: a window with its own status passes (red before), a second slot beside the region still throws, and two sibling statuses in the body of a window with no outlet throw (red before).
- reviewer: qse

TEST-CHANGE: `packages/apps/commise/ui/src/layout/__tests__/usePinnedFooter.test.tsx`

- kind: assertionEdit
- reason: the observer double records its targets, and a row is added for a footer with no pinned top row. No expected value of an older row changes.
- coverage: this file. With the guard on the missing top node removed, the new row fails.
- reviewer: qse

TEST-CHANGE: `packages/apps/commise/web/src/components/auth/__tests__/accountEraseReads.test.tsx`

- kind: assertionEdit
- reason: a failed or paused re-read of a whole list is now a wait. The two rows where a failed re-read kept the list, the row where a grown list failed, and the row where a running re-read made the button wait are rewritten to it.
- coverage: this file. A failed re-read on one page and on two pages waits and keeps the tick after the next read; a grown list that fails on its new page waits and then has both ticks; each row fails when its named fault is put in the read hook.
- reviewer: qse

TEST-CHANGE: `packages/apps/commise/mobile/tests/screens/AccountDangerZoneReads.native.test.tsx`

- kind: assertionEdit
- reason: a failed or paused re-read of a whole list is now a wait. The two rows where a failed re-read kept the list, the row where a grown list failed, and the row where a running re-read made the button wait are rewritten to it.
- coverage: this file. A failed re-read on one page and on two pages waits and keeps the tick after the next read; a grown list that fails on its new page waits and then has both ticks; each row fails when its named fault is put in the read hook.
- reviewer: qse

TEST-CHANGE: `packages/apps/commise/features/account/src/danger/__tests__/useAccountEraseFlow.test.tsx`

- kind: assertionEdit
- reason: the read no longer reports failed after a whole list, so the row takes the loading state and expects that nothing is sent.
- coverage: this row: it fails when confirm accepts a loading list. The row for a failed first read is in the dialog read tests.
- reviewer: qse

TEST-CHANGE: `packages/clients/recipe-service/src/__tests__/hooks.queries.test.ts`

- kind: assertionEdit
- reason: rows are added for a paused re-read and for the read that starts again after a failure.
- coverage: this file. No expected value of an older row changes.
- reviewer: qse

TEST-CHANGE: `packages/apps/commise/features/account/src/danger/__tests__/AccountEraseDialog.test.tsx`

- kind: assertionEdit
- reason: the host now nests the parts of the election as the children of the dialog, so the dialog takes no election, selection or toggle.
- coverage: the rows for the ticks, the toggle and the empty text moved to EraseDonateList.test.tsx; a new row checks that the children are drawn between the warning and the phrase. The other rows pass the parts as children.
- reviewer: qse

TEST-CHANGE: `packages/apps/commise/features/account/src/danger/__tests__/AccountEraseDialog.native.test.tsx`

- kind: assertionEdit
- reason: the host now nests the parts of the election as the children of the dialog, so the dialog takes no election, selection or toggle.
- coverage: the rows for the ticks, the toggle, the empty text, the row alignment and the capped title size moved to EraseDonateList.native.test.tsx; a new row checks that the children are drawn. The other rows pass the parts as children.
- reviewer: qse

TEST-CHANGE: `packages/apps/commise/features/account/src/danger/__tests__/AccountEraseDialogFooter.native.test.tsx`

- kind: assertionEdit
- reason: the host now nests the parts of the election as the children of the dialog, so the dialog takes no election, selection or toggle. The end of a wait is `waitEnd`, which names how it ended.
- coverage: this file; only the props and the name of the end of a wait change.
- reviewer: qse

TEST-CHANGE: `packages/apps/commise/features/account/src/danger/__tests__/AccountEraseDialogReveal.native.test.tsx`

- kind: assertionEdit
- reason: the host now nests the parts of the election as the children of the dialog, so the dialog takes no election, selection or toggle. The end of a wait is `waitEnd`, which names how it ended.
- coverage: this file; only the props and the name of the end of a wait change.
- reviewer: qse

TEST-CHANGE: `packages/apps/commise/features/account/src/danger/__tests__/AccountEraseDialogWaitHint.native.test.tsx`

- kind: assertionEdit
- reason: the host now nests the parts of the election as the children of the dialog, so the dialog takes no election, selection or toggle. The end of a wait is `waitEnd`, which names how it ended.
- coverage: this file; only the props and the name of the end of a wait change.
- reviewer: qse

TEST-CHANGE: `packages/apps/commise/features/account/src/danger/__tests__/useAccountEraseFlow.test.tsx`

- kind: assertionEdit
- reason: the host now nests the parts of the election as the children of the dialog, so the dialog takes no election, selection or toggle. The end of a wait is `waitEnd`, which names how it ended.
- coverage: this file; only the props and the name of the end of a wait change.
- reviewer: qse

TEST-CHANGE: `packages/apps/commise/web/src/components/app/__tests__/searchShortcut.test.tsx`

- kind: assertionEdit
- reason: the host now nests the parts of the election as the children of the dialog, so the dialog takes no election, selection or toggle.
- coverage: this file; only the props change.
- reviewer: qse

TEST-CHANGE: `packages/apps/commise/features/account/src/danger/__tests__/AccountEraseDialog.test.tsx`

- kind: assertionEdit
- reason: the dialog takes the words and the disabled state in place of the modes it worked them out from: `waitLine` replaces `waitsForRecipes`, `announcement` replaces `waitEnd`, and `disabled` replaces `canConfirm`.
- coverage: this file; the same moments are asserted, with the words in place of the modes, and no row goes. One assertion is added: with no waiting line the button has no description.
- reviewer: qse

TEST-CHANGE: `packages/apps/commise/features/account/src/danger/__tests__/AccountEraseDialog.native.test.tsx`

- kind: assertionEdit
- reason: the dialog takes the words and the disabled state in place of the modes it worked them out from: `waitLine` replaces `waitsForRecipes`, `announcement` replaces `waitEnd`, and `disabled` replaces `canConfirm`.
- coverage: this file; the same moments are asserted, with the words in place of the modes, and no row goes.
- reviewer: qse

TEST-CHANGE: `packages/apps/commise/features/account/src/danger/__tests__/AccountEraseDialogFooter.native.test.tsx`

- kind: assertionEdit
- reason: the dialog takes the words and the disabled state in place of the modes it worked them out from: `waitLine` replaces `waitsForRecipes`, `announcement` replaces `waitEnd`, and `disabled` replaces `canConfirm`.
- coverage: this file; the same moments are asserted, with the words in place of the modes, and no row goes.
- reviewer: qse

TEST-CHANGE: `packages/apps/commise/features/account/src/danger/__tests__/AccountEraseDialogReveal.native.test.tsx`

- kind: assertionEdit
- reason: the dialog takes the words and the disabled state in place of the modes it worked them out from: `waitLine` replaces `waitsForRecipes`, `announcement` replaces `waitEnd`, and `disabled` replaces `canConfirm`.
- coverage: this file; the same moments are asserted, with the words in place of the modes, and no row goes.
- reviewer: qse

TEST-CHANGE: `packages/apps/commise/features/account/src/danger/__tests__/AccountEraseDialogWaitHint.native.test.tsx`

- kind: assertionEdit
- reason: the dialog takes the words and the disabled state in place of the modes it worked them out from: `waitLine` replaces `waitsForRecipes`, `announcement` replaces `waitEnd`, and `disabled` replaces `canConfirm`.
- coverage: this file; the same moments are asserted, with the words in place of the modes, and no row goes. One assertion is added: with no waiting line the line is not drawn.
- reviewer: qse

TEST-CHANGE: `packages/apps/commise/features/account/src/danger/__tests__/useAccountEraseFlow.test.tsx`

- kind: assertionEdit
- reason: the dialog takes the words and the disabled state in place of the modes it worked them out from: `waitLine` replaces `waitsForRecipes`, `announcement` replaces `waitEnd`, and `disabled` replaces `canConfirm`.
- coverage: this file; the same moments are asserted, with the words in place of the modes, and no row goes.
- reviewer: qse

TEST-CHANGE: `packages/apps/commise/web/src/components/app/__tests__/searchShortcut.test.tsx`

- kind: assertionEdit
- reason: the dialog takes the words and the disabled state in place of the modes it worked them out from: `waitLine` replaces `waitsForRecipes`, `announcement` replaces `waitEnd`, and `disabled` replaces `canConfirm`.
- coverage: this file; the same moments are asserted, with the words in place of the modes, and no row goes.
- reviewer: qse
