# Test change: the Data sources page opens without an account (003A-DATASOURCES2)

TEST-CHANGE: `packages/clients/food-service/src/__tests__/client.test.ts`

- kind: assertionEdit
- reason: the list is public, so the client sends the read with no bearer and never asks for a token. The row that
  wanted `Bearer tok` now wants no `authorization` header and an uncalled token source.
- coverage: the bearer on a session read stays proven by the request-build rows. The list's `401` mapping row is
  unchanged. Red on the old client: the token source throws.
- reviewer: qse

TEST-CHANGE: `packages/apps/commise/web/src/app/__tests__/signedOutReturnPaths.test.tsx`

- kind: assertionEdit
- reason: anybody may read the page, so the `/legal/sources` row that wanted a redirect to sign-in goes.
- coverage: a new row holds that the page function draws with no session, never calls `auth()` and never redirects.
  The other pages' redirect rows are unchanged. Red on the old page: the redirect.
- reviewer: qse

TEST-CHANGE: `packages/apps/commise/web/src/app/[locale]/legal/sources/__tests__/page.test.ts`

- kind: assertionEdit
- reason: the page asks search engines not to index it, so its exact metadata gains `robots`.
- coverage: title and description keep their values; the row is now also the proof of `noindex`.
- reviewer: qse

TEST-CHANGE: `packages/apps/commise/web/src/app/[locale]/__tests__/accountPagesMetadata.test.ts`

- kind: assertionEdit
- reason: as above, for the data sources rows of the shared table.
- coverage: the other three routes' metadata is still compared exactly, with no `robots`.
- reviewer: qse
