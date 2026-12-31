# Test change: the token tests allow the cooking page's type and colour roles (0019-P1)

TEST-CHANGE: `packages/apps/commise/ui/src/tokens/__tests__/typeRoles.test.ts` blob=29eace4cf4733fa137e731cb27d419ff89a244ef

- kind: loosen
- reason: the cooking countdown is a figure set in Manrope. The rule "no figure is Manrope" is now the exact list of figures outside the body face, `timerFigure` alone.
- coverage: this file. Red when a second figure role is set in Manrope.
- reviewer: qse

TEST-CHANGE: `packages/apps/commise/ui/src/text/__tests__/scaledTypeHeadingOrder.test.ts` blob=a4311fc6615cf44580e721da6a719a65e9d06300

- kind: loosen
- reason: the cooking step and its countdown are read at arm's length, so they join the roles that may outrank a screen title. The exempt list is still exact.
- coverage: this file. Red when one more role is as large as a title at the largest text.
- reviewer: qse

TEST-CHANGE: `packages/apps/commise/ui/src/tokens/__tests__/colors.test.ts` blob=f8c05ce00603267dafc0d5ee22ecd327dcdfe90a

- kind: loosen
- reason: nine cooking roles are literals of the build spec with no palette entry, so they join the named exemptions. The test also asserts that none of them is a palette entry.
- coverage: this file, and `packages/apps/commise/ui/src/tokens/__tests__/cookingColors.test.ts`, which pins each value. Red when a role outside the list takes a literal.
- reviewer: qse

TEST-CHANGE: `packages/apps/commise/ui/src/lineFit/__tests__/wordWidth.test.ts` blob=f3c45aba69c31396fd75e56f00af1479ec268987

- kind: loosen
- reason: the generator now writes three faces, and the stale-table row ran past the default timeout on a loaded machine. It has 60 seconds. It asserts the same thing.
- coverage: this file. Red when the generator's digit rule is changed and the table is not regenerated.
- reviewer: qse
