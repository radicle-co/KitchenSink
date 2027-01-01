# Test change: two lookups of a public recipe's address

Two routes answer without a login. A photo's key holds the recipe's media key, not its id.

TEST-CHANGE: `packages/services/recipe-service/src/__tests__/app.module.test.ts` blob=262cb43c3e1af08af90e193886ba7a09b3d927e3

- kind: assertionEdit
- reason: The exact set of routes without the login check has the two lookups, each for `GET` and `HEAD`.
- coverage: The same case. The set is exact, so another exclusion still fails it.
- reviewer: qse

TEST-CHANGE: `packages/services/recipe-service/contract/__tests__/openapi.test.ts` blob=00807b9d56dd5ed00114803c6f4e1eb51fa381cf

- kind: assertionEdit
- reason: The two lookups are published without a credential, beside the health probes.
- coverage: The same case names every operation without a credential, so one more still fails it.
- reviewer: qse

TEST-CHANGE: `packages/services/recipe-service/tests/e2e/contract/photosContract.e2e.test.ts` blob=abd7f366861ea04347d183a487d758f902d422ae

- kind: assertionEdit
- reason: The key holds the recipe's media key, not the recipe's id.
- coverage: this file and `packages/services/recipe-service/tests/e2e/photos/upload.e2e.test.ts`.
- reviewer: qse

TEST-CHANGE: `packages/services/recipe-service/contract/__tests__/contract.test.ts` blob=f8c4119e85d39c25788c2ffd4458f91277aed19d

- kind: specialCase
- reason: The exact map from published component to schema has three more entries, the lookups' bodies.
- coverage: The same case. The map is exact, so a component that is not in it still fails.
- reviewer: qse
