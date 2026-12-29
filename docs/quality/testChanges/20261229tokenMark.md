# Test change: the token no longer carries the age mark

TEST-CHANGE: `packages/services/identity/tests/clerkAuth.service.test.ts` blob=a22fe6c557fa02a15dd91dfd729b6cd51f9e375d

- kind: assertionEdit
- reason: the exact expectation of a verified token no longer has the removed field (ADR-0116).
- coverage: the same expectation still compares the whole object.
- reviewer: qse

TEST-CHANGE: `packages/shared/clerk-verify/src/__tests__/clerkVerify.test.ts` blob=04db2088a24b1ed76db29f66308846bc42572aa1

- kind: assertionEdit
- reason: the rows for the removed field are deleted. The rows for a token with no, a null or a text `public_metadata` stay, and now say that such a token grants nothing.
- coverage: this file. With the check of `public_metadata` left out, the null row fails.
- reviewer: qse

TEST-CHANGE: `packages/shared/clerk-verify/src/__tests__/publishAge.test.ts` blob=absent

- kind: delete
- reason: the file proves only the reader of the age mark, which is removed (ADR-0116).
- coverage: none moves. The confirmation is kept by identity and is proven in `packages/services/identity/tests/e2e/ageAssurance.e2e.test.ts` and `packages/services/identity/tests/ageAssurance.integration.test.ts`.
- reviewer: qse

TEST-CHANGE: `packages/shared/clerk-verify/tests/publishAge.integration.test.ts` blob=absent

- kind: delete
- reason: as above, for the reader over really signed tokens.
- coverage: none moves. That a claim outside `public_metadata` grants nothing is proven for roles in `packages/shared/clerk-verify/tests/roles.integration.test.ts`.
- reviewer: qse
