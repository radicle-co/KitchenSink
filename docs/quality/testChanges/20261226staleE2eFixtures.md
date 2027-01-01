# Test change: four identity LOCAL e2e tests whose setup went stale

No assertion changed, and no source file changed.

TEST-CHANGE: `packages/services/identity/tests/e2e/bylineSnapshot.e2e.test.ts`

- kind: assertionEdit
- reason: `patchUserMe` reads the user through `ResolveUserService` before it writes. The stand-in was a bare `vi.fn()`,
  which returned `undefined`. The suite now uses the real `ResolveUserService` on the same database.
- coverage: the same file. With `updatedAt: new Date(0)` planted in `patchUserMe`, the four repaired tests failed.
- reviewer: qse
