# Test change: the Data sources page opens without an account (003A-DATASOURCES2)

TEST-CHANGE: `packages/clients/food-service/src/__tests__/client.test.ts`

- kind: assertionEdit
- reason: the list is public, so the client sends the read with no bearer and never asks for a token. The row that
  wanted `Bearer tok` now wants no `authorization` header and an uncalled token source.
- coverage: the bearer on a session read stays proven by the request-build rows. The list's `401` mapping row is
  unchanged. Red on the old client: the token source throws.
- reviewer: qse
