# Test change: the erase dialog says why a recipe cannot stay public

TEST-CHANGE: `packages/apps/commise/features/account/src/danger/__tests__/AccountEraseDialog.test.tsx` blob=7ebbc0be3ac0a93979ad42059a4403336941c58c

- kind: assertionEdit
- reason: a private recipe can be listed as deleted while none is offered. The dialog then says that none of the private recipes can be kept. Before, it said that there are none. The row expects the new line and not the old one. It draws the election as the host does.
- coverage: this file, and `eraseElectionParts.test.tsx`, which holds a row for the old line.
- reviewer: qse

TEST-CHANGE: `packages/apps/commise/features/account/src/danger/__tests__/AccountEraseDialog.native.test.tsx` blob=42a0998faee863d1ecd2aaee09bc5b88a7cd269d

- kind: assertionEdit
- reason: the same change on the phone.
- coverage: this file, and `eraseElectionParts.native.test.tsx`, which holds a row for the old line.
- reviewer: qse
