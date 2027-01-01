# Test change: the dialog frame's footer parts take the place of a hook

TEST-CHANGE: `packages/apps/commise/ui/src/dialogFrame/__tests__/DialogParts.native.test.tsx` blob=cf7367d92ffdfb0d506971418e76ae9794f5d477

- kind: assertionEdit
- reason: the package exports two footer parts and no longer the hook, so the error for a part outside a frame names the parts.
- coverage: this file. The row still compares the whole text.
- reviewer: qse

TEST-CHANGE: `packages/apps/commise/ui/src/dialogFrame/__tests__/DialogFooterMove.native.test.tsx` blob=85a287cbf2c3c4da4d987222ff9c43b4ef91ae86

- kind: fixtureEdit
- reason: the test's host nests the two parts that ship, where it wrote their rule by hand.
- coverage: this file. No assertion changes. Red with the two conditions swapped and with either part always drawn.
- reviewer: qse

TEST-CHANGE: `packages/apps/commise/ui/src/dialogFrame/__tests__/DialogBodyReveal.native.test.tsx` blob=db1285ec499fcc48da81faadd54772df49a76fa1

- kind: fixtureEdit
- reason: the same for this test's moving host.
- coverage: this file. No assertion changes.
- reviewer: qse
