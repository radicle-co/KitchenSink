# Test change: the recipe choice of the erase dialog is locked from the press

TEST-CHANGE: `packages/apps/commise/features/account/src/__tests__/erasureSequence.test.tsx` blob=cdbe3dce86f5f8170932739a5cf09fb80e299bc9

- kind: fixtureEdit
- reason: the sequence takes the cook, and a press also holds the list that was on the screen.
- coverage: this file. No assertion changes. The recipe step still gets the phrase and the ids, and nothing else.
- reviewer: qse

TEST-CHANGE: `packages/apps/commise/features/account/src/danger/__tests__/AccountEraseDialog.native.test.tsx` blob=955b8875c13d92d741fb88910777c12507cad987

- kind: assertionEdit
- reason: the dialog gets the state of each button and the words of a failure. One hidden region speaks the failure, so a row about the seen line looks for the words outside that region, and "no failure" means that every region is empty. The busy line is spoken only after a press in this opening.
- coverage: this file, and `AccountEraseDialogSpoken.native.test.tsx` for the order of what is heard. The rule that no failure shows while a request runs moved to `useAccountEraseFlowAttempts.test.tsx`.
- reviewer: qse

TEST-CHANGE: `packages/apps/commise/features/account/src/danger/__tests__/AccountEraseDialog.test.tsx` blob=c5efd9ff6cbcb1879ff0ddb22f6d56fe57949f72

- kind: assertionEdit
- reason: the same as on the phone: the state of each button, the words of a failure, and one hidden region that speaks it.
- coverage: this file. The rule that no failure shows while a request runs moved to `useAccountEraseFlowAttempts.test.tsx`.
- reviewer: qse

TEST-CHANGE: `packages/apps/commise/features/account/src/danger/__tests__/AccountEraseDialogFooter.native.test.tsx` blob=46ef28d5630266b83e5b1926be5d6368dcf8c6a9

- kind: assertionEdit
- reason: the finder of the failure takes the seen line, not the hidden region. The footer row looks for the words, because the seen line has no alert role now.
- coverage: this file. A seen line in the footer still fails.
- reviewer: qse

TEST-CHANGE: `packages/apps/commise/features/account/src/danger/__tests__/AccountEraseDialogReveal.native.test.tsx` blob=c0a1dc6197946d0f01e578e79b6efd629e89c4ff

- kind: fixtureEdit
- reason: the new props of the dialog.
- coverage: this file. No assertion changes.
- reviewer: qse

TEST-CHANGE: `packages/apps/commise/features/account/src/danger/__tests__/AccountEraseDialogWaitHint.native.test.tsx` blob=2e3c374cc76e9302e4838c19a16de1a235468403

- kind: fixtureEdit
- reason: the new props of the dialog.
- coverage: this file. No assertion changes.
- reviewer: qse

TEST-CHANGE: `packages/apps/commise/features/account/src/danger/__tests__/EraseDonateList.test.tsx` blob=4ff261d8abaae67177db942139cd32646f3ada8e

- kind: assertionEdit
- reason: a row of the list is a button with the checkbox role now, so the state is read from `aria-checked`.
- coverage: this file, with new rows for the keyboard and for a row that cannot be changed.
- reviewer: qse

TEST-CHANGE: `packages/apps/commise/features/account/src/danger/__tests__/eraseElectionParts.native.test.tsx` blob=4108df6897ac7b419579ca699ebf4aaad4b67d79

- kind: fixtureEdit
- reason: the parts take two more values: whether the choice is held, and the sentence that says why.
- coverage: this file. No earlier assertion changes. New rows show the sentence over the same rows.
- reviewer: qse

TEST-CHANGE: `packages/apps/commise/features/account/src/danger/__tests__/eraseElectionParts.test.tsx` blob=800bcabdaffd8423e6b7889edc33636f856d14d6

- kind: fixtureEdit
- reason: the same two values on web.
- coverage: this file. No earlier assertion changes.
- reviewer: qse

TEST-CHANGE: `packages/apps/commise/features/account/src/danger/__tests__/useAccountEraseControl.test.ts` blob=368d3be61cda375ddefc5947509c79fb01a5556c

- kind: assertionEdit
- reason: the control reads a failed sign-out from the attempts and no longer takes a callback. The rows run the real sequence and count the failures.
- coverage: this file. That the next cook sees no message is held by `accountEraseOneCook.test.tsx` and `AccountDangerZoneOneCook.native.test.tsx`.
- reviewer: qse

TEST-CHANGE: `packages/apps/commise/features/account/src/danger/__tests__/useAccountEraseFlow.test.tsx` blob=ddc8ace2c36bf8ce96eac0da48462019d958b3e5

- kind: assertionEdit
- reason: the flow gives the state of each button and the words of a failure. A failure at the account step has words of its own. After a success the button stays busy until the session ends.
- coverage: this file and `useAccountEraseFlowAttempts.test.tsx`. That a failed sign-out reaches the page is held by `useAccountEraseControl.test.ts`.
- reviewer: qse

TEST-CHANGE: `packages/apps/commise/mobile/tests/screens/AccountDangerZone.native.test.tsx` blob=5e369a3f7a48ca176b2129db44cd81e30094599c

- kind: assertionEdit
- reason: a failure at the account step has words of its own. A sign-out is refused as the app refuses it, with the connection off, and the client is not called. The check for the text of a client error is gone, because that error cannot occur in this row.
- coverage: this file.
- reviewer: qse

TEST-CHANGE: `packages/apps/commise/mobile/tests/screens/AccountDangerZoneOneCook.native.test.tsx` blob=49587dcaa548ebf7f0807460eaec8002b98cf4a0

- kind: fixtureEdit
- reason: the doubles can refuse a request, return recipes and keep the cook on the screen after the session ended.
- coverage: this file. No earlier assertion changes. New rows hold the locked choice.
- reviewer: qse

TEST-CHANGE: `packages/apps/commise/web/src/components/app/__tests__/searchShortcut.test.tsx` blob=30817fc2d3f0637b42af4a74813a1d4bb8df2868

- kind: fixtureEdit
- reason: the new props of the dialog.
- coverage: this file. No assertion changes.
- reviewer: qse

TEST-CHANGE: `packages/apps/commise/web/src/components/auth/__tests__/AccountEraseForm.test.tsx` blob=647dc078a4b4af1d6ebd41faa95e692acbe27afa

- kind: delete
- reason: one row is deleted: "surfaces the same alert when the sign-out resolves but the navigation throws". The app has no signed-in cook at that moment, so the state of the row cannot occur. A failure that late is open in issue #732. The other rows read what the regions say, and the sign-out is refused with the connection off.
- coverage: this file, for a sign-out that is refused and for one that ends without the session ending.
- reviewer: qse

TEST-CHANGE: `packages/apps/commise/web/src/components/auth/__tests__/accountEraseOneCook.test.tsx` blob=fc52d4e5ce842f592f82366f1cc698e08b7b9643

- kind: assertionEdit
- reason: the region for a failure is always there, so "no message" means that every region is empty and the words are not on the page. The doubles are the same as on the phone.
- coverage: this file. New rows hold the locked choice.
- reviewer: qse

TEST-CHANGE: `packages/apps/commise/web/src/components/auth/__tests__/accountEraseReads.test.tsx` blob=aae7636feb62ab4ec37e95fc01854cc925cd6d6e

- kind: assertionEdit
- reason: a row of the list has no label element now, so its title is read from the row.
- coverage: this file. The order of all 101 titles is still compared. New rows hold the choice through a list that grows.
- reviewer: qse

TEST-CHANGE: `packages/apps/commise/web/tests/e2e/accountDangerZone.spec.ts` blob=89b07d82b9d70b3abeede923a5cc41d6ae8c6144

- kind: assertionEdit
- reason: the place of a failure is measured on its seen line, because the hidden region holds the same words.
- coverage: this file. A new test holds the locked choice after the person left the page and came back.
- reviewer: qse

TEST-CHANGE: `packages/tools/repoGuards/__tests__/patternRegister.test.ts` blob=d9413279562ee35893eab26808f68d352ce61563

- kind: assertionEdit
- reason: one component more states its kind, so the exact count of those that do not falls from 177 to 176.
- coverage: this file. The count is exact and is compared with the generated list.
- reviewer: qse
