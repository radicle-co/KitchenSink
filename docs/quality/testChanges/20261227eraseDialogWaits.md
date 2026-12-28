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
- reason: the dialog takes the read state and no longer checks the phrase itself. A group of one private-food recipe now has the singular sentence.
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
