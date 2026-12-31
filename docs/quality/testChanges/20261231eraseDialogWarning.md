# Test change: the erase dialog warns at the button when the recipes did not load, and starts at its title on the web

TEST-CHANGE: `packages/apps/commise/features/account/src/danger/__tests__/useAccountEraseFlow.test.tsx` blob=89744d0e3f79a4db72d73489080e9b9cd2ff5b49

- kind: assertionEdit
- reason: a wait that ends without the recipes is no longer announced, because the warning at the button is its own
  spoken line. A press made without a list keeps that warning while a new read runs, where the button showed no line.
  The other changed lines are new rows for the warning.
- coverage: this file. The failed case asserts the empty announcement and the warning in one row. The end of a wait
  with the recipes read is still asserted.
- reviewer: qse

TEST-CHANGE: `packages/apps/commise/features/account/src/danger/__tests__/AccountEraseDialog.test.tsx` blob=e8c62215b7b7fcf4ab086c1a30d5aa6c1176e474

- kind: assertionEdit
- reason: one row passed the list's failure text as the announcement, which the dialog is no longer given. It now
  passes the waiting line and then the warning, and the same region says the warning. The other changed lines are new
  rows.
- coverage: this file. The text in the list's place is still shown once and is in no spoken region.
- reviewer: qse

TEST-CHANGE: `packages/apps/commise/features/account/src/danger/__tests__/AccountEraseDialog.native.test.tsx` blob=8ee622af6deb0039fa429ceecf3697b281165cef

- kind: assertionEdit
- reason: the same as on the web. On the phone the warning is seen at the button and said by the hidden region.
- coverage: this file.
- reviewer: qse

TEST-CHANGE: `packages/apps/commise/web/tests/e2e/accountDangerZone.spec.ts` blob=a31673e0ce85c19f142a46f8b4af40f966cf5103

- kind: fixtureEdit
- reason: the helper that finds the foot's top also knows the warning line, and the helper that opens the dialog with
  a held list can now fail that list. No earlier assertion changes. The other changed lines are two new rows.
- coverage: this file. With the warning not found, the foot's top would be read from the buttons alone.
- reviewer: qse
