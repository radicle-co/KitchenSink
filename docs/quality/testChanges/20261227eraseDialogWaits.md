# Test change: the erase dialog waits for the whole recipe list

TEST-CHANGE: `packages/clients/recipe-service/src/__tests__/hooks.queries.test.ts` blob=30d543ec2266a8053f6f863667a3ef38f3238aa2

- kind: delete
- reason: the owner-list read answers one state (loading, failed or complete), so the rows compare that whole result. The row for a failure in the middle of the pager is deleted: it had the same set-up and state as the row that proves the pager stops. Then: rows are added for a paused re-read and for the read that starts again after a failure. One row holds that a two-page read never draws failed between its pages. One row holds that a failed list being read again draws loading.
- coverage: this file. With `data` left out of the pager effect, the three-page row fails. The row that proves the pager stops covers the deleted one. Then: this file. No expected value of an older row changes.
- reviewer: qse

TEST-CHANGE: `packages/clients/recipe-service/src/__tests__/queries.test.ts` blob=8794b179623c091034b28fe60bfa61166633ca9d

- kind: assertionEdit
- reason: the infinite list query now passes its cancel signal to the request.
- coverage: this test, and both "re-read that was running at the close" rows in `packages/apps/commise/web/src/components/auth/__tests__/accountEraseReads.test.tsx` and `packages/apps/commise/mobile/tests/screens/AccountDangerZoneReads.native.test.tsx`, which fail when the query function does not read the signal.
- reviewer: qse

TEST-CHANGE: `packages/apps/commise/features/account/src/__tests__/erasure.test.ts` blob=3697b0963fefaa9a9ee124d1dd484a1a2fd500cc

- kind: delete
- reason: the two predicates and two selectors are replaced by one rule that gives each recipe one place, so their cases are deleted with them.
- coverage: the table of places in the same file has a row for each old case (public published, private, drafts, private food true, false and absent), one for input order and one for no group.
- reviewer: qse

TEST-CHANGE: `packages/apps/commise/features/account/src/danger/__tests__/useAccountEraseFlow.test.tsx` blob=9122b75a8050a2bd1df2d9553ce0a227d17b304f

- kind: assertionEdit
- reason: the flow takes the read state instead of separate yes or no values, and confirm refuses a wrong phrase or an unfinished read. Then: the read no longer reports failed after a whole list, so the row takes the loading state and expects that nothing is sent. Then: the host now nests the parts of the election as the children of the dialog, so the dialog takes no election, selection or toggle. The end of a wait is `waitEnd`, which names how it ended. Then: the dialog takes the words and the disabled state in place of the modes it worked them out from: `waitLine` replaces `waitsForRecipes`, `announcement` replaces `waitEnd`, and `disabled` replaces `canConfirm`. Then: the ready sentence is pinned as a literal.
- coverage: this file. On the previous flow all of its new rows fail. With the in-flight condition removed from `canConfirm`, the submitting row fails. Then: this row: it fails when confirm accepts a loading list. The row for a failed first read is in the dialog read tests. Then: this file; only the props and the name of the end of a wait change. Then: this file; the same moments are asserted, with the words in place of the modes, and no row goes.
- reviewer: qse

TEST-CHANGE: `packages/apps/commise/features/account/src/danger/__tests__/AccountEraseDialog.test.tsx` blob=c3aa5879cc97b3909ff4b4128328032e00807c2d

- kind: assertionEdit
- reason: the dialog takes the read state and no longer checks the phrase itself. A group of one private-food recipe now has the singular sentence. The measured box now holds the waiting line and the buttons, so two helpers go one level up; no expected value changes, and one new row fails when the buttons alone are measured. Then: the host now nests the parts of the election as the children of the dialog, so the dialog takes no election, selection or toggle. Then: the dialog takes the words and the disabled state in place of the modes it worked them out from: `waitLine` replaces `waitsForRecipes`, `announcement` replaces `waitEnd`, and `disabled` replaces `canConfirm`.
- coverage: this file, and the phrase rule in the flow test. With a spoken region that is drawn only when it has text, the row for both empty regions fails. Then: the rows for the ticks, the toggle and the empty text moved to EraseDonateList.test.tsx; a new row checks that the children are drawn between the warning and the phrase. The other rows pass the parts as children. Then: this file; the same moments are asserted, with the words in place of the modes, and no row goes. One assertion is added: with no waiting line the button has no description.
- reviewer: qse

TEST-CHANGE: `packages/apps/commise/features/account/src/danger/__tests__/AccountEraseDialog.native.test.tsx` blob=d187c82b6c39c1570b9d5166997a00d088cf7952

- kind: assertionEdit
- reason: the same change as the web dialog test. Then: the host now nests the parts of the election as the children of the dialog, so the dialog takes no election, selection or toggle. Then: the dialog takes the words and the disabled state in place of the modes it worked them out from: `waitLine` replaces `waitsForRecipes`, `announcement` replaces `waitEnd`, and `disabled` replaces `canConfirm`.
- coverage: this file, `AccountEraseDialogWaitHint.native.test.tsx` and the phrase rule in the flow test. Then: the rows for the ticks, the toggle, the empty text, the row alignment and the capped title size moved to EraseDonateList.native.test.tsx; a new row checks that the children are drawn. The other rows pass the parts as children. Then: this file; the same moments are asserted, with the words in place of the modes, and no row goes.
- reviewer: qse

TEST-CHANGE: `packages/apps/commise/mobile/tests/screens/AccountDangerZone.native.test.tsx` blob=3dbe6e0705229a0b7ec51451f051ffb6a0f75e8c

- kind: assertionEdit
- reason: set-up only. The doubled read answers the new state, with recipes from the shared fixture. No expected value changes.
- coverage: this test, and the read itself in `packages/apps/commise/web/src/components/auth/__tests__/accountEraseReads.test.tsx` and `packages/apps/commise/mobile/tests/screens/AccountDangerZoneReads.native.test.tsx`.
- reviewer: qse

TEST-CHANGE: `packages/apps/commise/mobile/tests/screens/ProfileScreen.native.test.tsx` blob=e5ef64a5bc77666e5b5ef3c5d88019bf5ef9726e

- kind: assertionEdit
- reason: set-up only. The doubled read answers the new state. No expected value changes.
- coverage: this test, and the read itself in `packages/apps/commise/web/src/components/auth/__tests__/accountEraseReads.test.tsx` and `packages/apps/commise/mobile/tests/screens/AccountDangerZoneReads.native.test.tsx`.
- reviewer: qse

TEST-CHANGE: `packages/apps/commise/mobile/tests/screens/AppRoot.recipeTap.native.test.tsx` blob=190fc21ec5f419b01362f7de36b2c2b739b7d4e8

- kind: assertionEdit
- reason: set-up only. The doubled read answers the new state. No expected value changes.
- coverage: this test, and the read itself in `packages/apps/commise/web/src/components/auth/__tests__/accountEraseReads.test.tsx` and `packages/apps/commise/mobile/tests/screens/AccountDangerZoneReads.native.test.tsx`.
- reviewer: qse

TEST-CHANGE: `packages/apps/commise/web/src/components/auth/__tests__/AccountEraseForm.test.tsx` blob=9683cd106e5968368a280ba7976a1c48448ceb01

- kind: assertionEdit
- reason: set-up only. The doubled read answers the new state. No expected value changes.
- coverage: this test, and the read itself in `packages/apps/commise/web/src/components/auth/__tests__/accountEraseReads.test.tsx` and `packages/apps/commise/mobile/tests/screens/AccountDangerZoneReads.native.test.tsx`.
- reviewer: qse

TEST-CHANGE: `packages/apps/commise/web/src/components/app/__tests__/searchShortcut.test.tsx` blob=efd5c97349d4efd3d68c5cb04ced26e934fedbea

- kind: assertionEdit
- reason: set-up only. The doubled read answers the new state. No expected value changes. Then: the host now nests the parts of the election as the children of the dialog, so the dialog takes no election, selection or toggle. Then: the dialog takes the words and the disabled state in place of the modes it worked them out from: `waitLine` replaces `waitsForRecipes`, `announcement` replaces `waitEnd`, and `disabled` replaces `canConfirm`.
- coverage: this test, and the read itself in `packages/apps/commise/web/src/components/auth/__tests__/accountEraseReads.test.tsx` and `packages/apps/commise/mobile/tests/screens/AccountDangerZoneReads.native.test.tsx`. Then: this file; only the props change. Then: this file; the same moments are asserted, with the words in place of the modes, and no row goes.
- reviewer: qse

TEST-CHANGE: `packages/apps/commise/mobile/.maestro/accountDangerZone.yaml` blob=60c0ca50f7de53f2b7c76600ee1aefdb913d9b98

- kind: loosen
- reason: the dialog gets more rows, so the scroll to the phrase field is longer and its time limit goes from 20 to 40 s.
- coverage: the flow itself; the asserts after the scroll are unchanged.
- reviewer: qse

TEST-CHANGE: `packages/apps/commise/mobile/.maestro/accountErasure.yaml` blob=63282cf6de077083a200f0a24f1954068491948c

- kind: loosen
- reason: the dialog gets more rows, so the scroll to the phrase field is longer and its time limit goes from 20 to 40 s.
- coverage: the flow itself; the asserts after the scroll are unchanged.
- reviewer: qse

TEST-CHANGE: `packages/tools/repoGuards/__tests__/maestroScrollPins.test.ts` blob=48f2a7067c6c1591f743411b6b7c1e919742fbd7

- kind: assertionEdit
- reason: the row that drops the centring line matches the new limit in the two flows. Then: a row pins each 40 s wait of the two erase flows.
- coverage: this row: it still fails when the replacement finds nothing.
- reviewer: qse

TEST-CHANGE: `packages/apps/commise/features/account/src/danger/__tests__/AccountEraseDialogFooter.native.test.tsx` blob=48d8bb9010f3e937473ab1c183b62d07fa16f852

- kind: assertionEdit
- reason: the dialog takes the read state. Rows are added for the waiting line in the footer and the one spoken region. Then: the host now nests the parts of the election as the children of the dialog, so the dialog takes no election, selection or toggle. The end of a wait is `waitEnd`, which names how it ended. Then: the dialog takes the words and the disabled state in place of the modes it worked them out from: `waitLine` replaces `waitsForRecipes`, `announcement` replaces `waitEnd`, and `disabled` replaces `canConfirm`.
- coverage: this file. The other expected values are unchanged. Then: this file; only the props and the name of the end of a wait change. Then: this file; the same moments are asserted, with the words in place of the modes, and no row goes.
- reviewer: qse

TEST-CHANGE: `packages/apps/commise/features/account/src/danger/__tests__/AccountEraseDialogReveal.native.test.tsx` blob=04f50233ee23fb8270ae4537ac4aeafadd2b7077

- kind: assertionEdit
- reason: set-up only. The dialog takes the read state. No expected value changes. Then: the host now nests the parts of the election as the children of the dialog, so the dialog takes no election, selection or toggle. The end of a wait is `waitEnd`, which names how it ended. Then: the dialog takes the words and the disabled state in place of the modes it worked them out from: `waitLine` replaces `waitsForRecipes`, `announcement` replaces `waitEnd`, and `disabled` replaces `canConfirm`.
- coverage: this file. Then: this file; only the props and the name of the end of a wait change. Then: this file; the same moments are asserted, with the words in place of the modes, and no row goes.
- reviewer: qse

TEST-CHANGE: `packages/apps/commise/ui/src/testing/windowSnackbar.tsx` blob=4e203061fad7b89bbb4ea84ffbe70dfea28fe9ec

- kind: loosen
- reason: the helper counts only the status elements beside the snackbar region, because a dialog can hold status regions of its own. It also requires the region to be a child of the window.
- coverage: `src/testing/__tests__/windowSnackbar.test.tsx`: a window with its own status passes (red before), a second slot beside the region still throws, and two sibling statuses in the body of a window with no outlet throw (red before).
- reviewer: qse

TEST-CHANGE: `packages/apps/commise/ui/src/layout/__tests__/usePinnedFooter.test.tsx` blob=0ea65ff98f4d3ea8d70e9910a93fac06d5718eed

- kind: assertionEdit
- reason: the observer double records its targets, and a row is added for a footer with no pinned top row. No expected value of an older row changes.
- coverage: this file. With the guard on the missing top node removed, the new row fails.
- reviewer: qse

TEST-CHANGE: `packages/apps/commise/web/src/components/auth/__tests__/accountEraseReads.test.tsx` blob=96aa5302c9c1b2c3234d4eccfaeeb50e1c972d37

- kind: assertionEdit
- reason: a failed or paused re-read of a whole list is now a wait. The two rows where a failed re-read kept the list, the row where a grown list failed, and the row where a running re-read made the button wait are rewritten to it.
- coverage: this file. A failed re-read on one page and on two pages waits and keeps the tick after the next read; a grown list that fails on its new page waits and then has both ticks; each row fails when its named fault is put in the read hook.
- reviewer: qse

TEST-CHANGE: `packages/apps/commise/mobile/tests/screens/AccountDangerZoneReads.native.test.tsx` blob=7eedca60b86880c3ba36e764391cc7a87b10293b

- kind: assertionEdit
- reason: a failed or paused re-read of a whole list is now a wait. The two rows where a failed re-read kept the list, the row where a grown list failed, and the row where a running re-read made the button wait are rewritten to it.
- coverage: this file. A failed re-read on one page and on two pages waits and keeps the tick after the next read; a grown list that fails on its new page waits and then has both ticks; each row fails when its named fault is put in the read hook.
- reviewer: qse

TEST-CHANGE: `packages/apps/commise/features/account/src/danger/__tests__/AccountEraseDialogWaitHint.native.test.tsx` blob=9b2398fc62a39948718cf6cf95bb774784459d1e

- kind: assertionEdit
- reason: the host now nests the parts of the election as the children of the dialog, so the dialog takes no election, selection or toggle. The end of a wait is `waitEnd`, which names how it ended. Then: the dialog takes the words and the disabled state in place of the modes it worked them out from: `waitLine` replaces `waitsForRecipes`, `announcement` replaces `waitEnd`, and `disabled` replaces `canConfirm`.
- coverage: this file; only the props and the name of the end of a wait change. Then: this file; the same moments are asserted, with the words in place of the modes, and no row goes. One assertion is added: with no waiting line the line is not drawn.
- reviewer: qse
