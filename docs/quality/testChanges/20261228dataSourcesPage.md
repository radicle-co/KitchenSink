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

## The token sheet gains the public page's tokens

TEST-CHANGE: `packages/apps/commise/ui/src/tokens/__tests__/webTokens.snapshot.test.ts`

- kind: assertionEdit
- reason: The sheet is exact, and the public page adds its own tokens in both themes. No older line changes.
- coverage: The same snapshot, which now holds the new lines too.
- reviewer: qse

## The two button labels on the phone's sign-in screen

TEST-CHANGE: `packages/apps/commise/mobile/tests/screens/login.native.test.tsx`

- kind: assertionEdit
- reason: The label is read from `authSurfaceMessages`, which the web header uses too. The word and the queries are the
  same.
- coverage: `authSurfaceMessages.test.ts` pins the word.
- reviewer: qse

## The two button labels on the phone's sign-up screen

TEST-CHANGE: `packages/apps/commise/mobile/tests/screens/signup.native.test.tsx`

- kind: assertionEdit
- reason: The labels are read from `authSurfaceMessages`. The words and the queries are the same.
- coverage: `authSurfaceMessages.test.ts` pins the words.
- reviewer: qse

## The label on the phone's complete-sign-up screen

TEST-CHANGE: `packages/apps/commise/mobile/tests/screens/CompleteSignUpScreen.native.test.tsx`

- kind: assertionEdit
- reason: The label is read from `authSurfaceMessages`. The word and the query are the same.
- coverage: `authSurfaceMessages.test.ts` pins the word.
- reviewer: qse

## Two ref entries for the public page

TEST-CHANGE: `packages/tools/repoGuards/__tests__/patternRegister.test.ts`

- kind: specialCase
- reason: The guard lists every ref site with a verdict. The public header hands node handles to the two hooks that watch
  the page, and the frame chooser asks whether focus is inside a frame that is about to leave. Two entries were added. No
  assertion changed.
- coverage: `usePageScrolled.test.tsx`, `useSharesOneRow.test.tsx` and the focus rows of `SourcesRouteContent.test.tsx`.
- reviewer: qse
