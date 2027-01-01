# Test change: the erase dialog warns at the button when the recipes did not load, and starts at its title on the web

TEST-CHANGE: `packages/apps/commise/features/account/src/danger/__tests__/useAccountEraseFlow.test.tsx` blob=6913ecfe10c1aeab86e99cf09f506099ce500d85

- kind: assertionEdit
- reason: a wait that ends without the recipes is no longer announced, because the warning at the button is its own
  spoken line. A press made without a list keeps that warning while a new read runs, where the button showed no line.
  The other changed lines are new rows for the warning.
- coverage: this file. The failed case asserts the empty announcement and the warning in one row. The end of a wait
  with the recipes read is still asserted.
- reviewer: qse

TEST-CHANGE: `packages/apps/commise/features/account/src/danger/__tests__/AccountEraseDialog.test.tsx` blob=faeb295eedbf4096485e0eb86057e54a034f2be7

- kind: assertionEdit
- reason: one row passed the list's failure text as the announcement, which the dialog is no longer given. It now
  passes the waiting line and then the warning, and the same region says the warning. One row said that nothing
  scrolls while the foot is not pinned. It now says that the focused phrase field is brought into view, because a list
  that fails grows the body above the field. The browser rows at 568 and 800 px failed without that scroll. The row
  for opening focused the phrase field by hand, which no opening does: the title has the focus there now. The other
  changed lines are new rows.
- coverage: this file. The text in the list's place is still shown once and is in no spoken region.
- reviewer: qse

TEST-CHANGE: `packages/apps/commise/features/account/src/danger/__tests__/AccountEraseDialog.native.test.tsx` blob=dba061cbdb24a5dd11f896d63fbb9082720747ec

- kind: assertionEdit
- reason: the same as on the web. On the phone the warning is seen at the button and said by the hidden region.
- coverage: this file.
- reviewer: qse

TEST-CHANGE: `packages/apps/commise/web/tests/e2e/accountDangerZone.spec.ts` blob=f6e89c7bec9360a22a95a9455c9ba5b4deae4b88

- kind: fixtureEdit
- reason: the helper that finds the foot's top also knows the warning line, and the helper that opens the dialog with
  a held list can now fail that list. No earlier assertion changes. The helper that scrolls a field partly under the foot is renamed, because the title row also uses it on a checkbox. The other changed lines are new rows.
- coverage: this file. If the warning is not found, the foot's top is read from the buttons alone.
- reviewer: qse
