# Test change: the erase dialog says why a recipe cannot stay public

TEST-CHANGE: `packages/apps/commise/features/account/src/danger/__tests__/AccountEraseDialog.test.tsx` blob=7ebbc0be3ac0a93979ad42059a4403336941c58c

- kind: assertionEdit
- reason: when a private recipe is listed as deleted and none is offered, the dialog says that none of the private recipes can be kept as they are, in place of saying that there are none. The row expects the new line and the absence of the old one, and draws the election as the host does.
- coverage: this file, and `eraseElectionParts.test.tsx`, which holds a row for the old line.
- reviewer: qse

TEST-CHANGE: `packages/apps/commise/features/account/src/danger/__tests__/AccountEraseDialog.native.test.tsx` blob=48a5b77e2acede5de50b8c375796fe969b7f967d

- kind: assertionEdit
- reason: the same change on the phone.
- coverage: this file, and `eraseElectionParts.native.test.tsx`, which holds a row for the old line.
- reviewer: qse

TEST-CHANGE: `packages/services/recipe-service/tests/e2e/recipes/notKeepableReason.e2e.test.ts` blob=2642b77956cfa602ea3835a59bc5dd7e911cb8c1

- kind: fixtureEdit
- reason: a call can be made as a second cook, and the clean-up removes that cook's rows. One row is added.
- coverage: this file. No earlier assertion changes.
- reviewer: qse
