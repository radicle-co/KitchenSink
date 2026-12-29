# Test change: the new card on the Data sources page (003A-SOURCECARD1)

TEST-CHANGE: `packages/apps/commise/features/recipes/src/dataSources/__tests__/DataSourceCard.test.tsx`

- kind: assertionEdit
- reason: the card has a new look and a new order. The bold half of the first row goes, the 600 px class row goes, and the edition row reads the whole text of the first definition.
- coverage: the name of the publisher is still found. The 600 px rule is proved by positions in the browser spec. New rows cover the order, the dates, the underline and the license without a link.
- reviewer: qse

TEST-CHANGE: `packages/apps/commise/web/tests/e2e/dataSources.spec.ts`

- kind: assertionEdit
- reason: the 320 px row is replaced by one at 200 % text.
- coverage: the new row is stricter: it also measures every text against its box, with the longest name, edition and credit, and one address in a credit. New rows cover the link boxes, the dates, the term places and the placeholder height.
- reviewer: qse

TEST-CHANGE: `packages/apps/commise/ui/src/tokens/__tests__/colors.test.ts`

- kind: assertionEdit
- reason: two new color roles. The list of exemptions grows from five to six.
- coverage: the value of each new role is pinned in both themes.
- reviewer: qse

TEST-CHANGE: `packages/apps/commise/ui/src/tokens/__tests__/webTokens.snapshot.test.ts`

- kind: assertionEdit
- reason: six new lines in the generated theme for the two roles.
- coverage: no old line of the snapshot changes.
- reviewer: qse

TEST-CHANGE: `packages/apps/commise/features/recipes/src/dataSources/__tests__/DataSourceCard.native.test.tsx`

- kind: assertionEdit
- reason: the card is drawn with Tamagui and has a new look, order and sizes.
- coverage: colors, link boxes, underline, order, language of the credit and term places are each asserted. A line limit of one or of two turns the no-limit row red. The heading grows to 1.5 times, the house limit of its role; other texts grow to 2.
- reviewer: qse

TEST-CHANGE: `packages/apps/commise/features/recipes/src/dataSources/__tests__/DataSourcesSkeleton.native.test.tsx`

- kind: assertionEdit
- reason: the placeholder has the height and fill of the new card.
- coverage: height and fill are asserted on three placeholders that the row counts first.
- reviewer: qse
