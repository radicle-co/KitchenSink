# Test change: the token template leaves `tokenSourceFrom` (ERASEDIALOG-0)

TEST-CHANGE: `packages/apps/commise/features/account/src/session/__tests__/tokenSourceFrom.test.ts`

- kind: delete
- reason: `useProfileServiceClient` now names the token template on the mint it binds to the cook, so
  `tokenSourceFrom` has no template parameter and the case that passed one through it has nothing to drive.
- coverage: `packages/apps/commise/features/account/src/session/__tests__/useProfileServiceClient.test.tsx`. With the
  template dropped from the hook's mint, its "forwards forceRefresh" case fails. With an empty template key named when
  the app gives none, its "names no token template" case fails.
- reviewer: qse

TEST-CHANGE: `packages/apps/commise/features/account/src/session/__tests__/signOutAndVerify.test.ts`

- kind: assertionEdit
- reason: the client type now requires `user`, so the double carries it and the expected value of "refuses before it
  delegates" names it too. The row proves the same as before.
- coverage: the same row.
- reviewer: qse
