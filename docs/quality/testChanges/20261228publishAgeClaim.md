# 003B-AGE1: the verified claims carry one more field

TEST-CHANGE: packages/services/identity/tests/clerkAuth.service.test.ts blob=b6a39961770ee626e93d614f03b94d1ba5d33e77

- kind: assertionEdit
- reason: `VerifiedClerkClaims` gains the required `publishAgeMet` (003B-FR-016), so the exact-match expectation of a verified token names it, with the value false for a token that carries no claim.
- coverage: the same expectation still compares the whole object. The value itself is proven in `packages/shared/clerk-verify/src/__tests__/publishAge.test.ts`, `packages/shared/clerk-verify/src/__tests__/clerkVerify.test.ts` and `packages/shared/clerk-verify/tests/publishAge.integration.test.ts`: a parser that reads `>= 16` fails three rows, and a read from the top level of the token fails two.
- reviewer: qse
