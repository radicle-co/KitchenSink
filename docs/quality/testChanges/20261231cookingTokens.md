# Test change: the token tests allow the cooking page's type and colour roles (0019-P1)

TEST-CHANGE: `packages/apps/commise/ui/src/tokens/__tests__/typeRoles.test.ts` blob=29eace4cf4733fa137e731cb27d419ff89a244ef

- kind: loosen
- reason: the cooking countdown is a figure set in Manrope. The rule "no figure is Manrope" is now the exact list of figures outside the body face, `timerFigure` alone.
- coverage: this file. Red when a second figure role is set in Manrope.
- reviewer: qse

TEST-CHANGE: `packages/apps/commise/ui/src/text/__tests__/scaledTypeHeadingOrder.test.ts` blob=c572d674f6e364b7164fdc64a9fb1478d0117a7d

- kind: loosen
- reason: the cooking step and its countdown are read at arm's length, so they join the roles that may outrank a screen title. The exempt list is still exact.
- coverage: this file. Red when one more role is as large as a title at the largest text.
- reviewer: qse

TEST-CHANGE: `packages/apps/commise/ui/src/tokens/__tests__/colors.test.ts` blob=5fb286ce18d7816bde7885e6b03693266448ab48

- kind: loosen
- reason: nine cooking roles are literals of the build spec with no palette entry, so they join the named exemptions. The test also asserts that none of them is a palette entry.
- coverage: this file, and `packages/apps/commise/ui/src/tokens/__tests__/cookingColors.test.ts`, which pins each value. Red when a role outside the list takes a literal.
- reviewer: qse

TEST-CHANGE: `packages/apps/commise/ui/src/lineFit/__tests__/wordWidth.test.ts` blob=972a407faf1f72e1e8679e63cf0f7ca5d9404800

- kind: loosen
- reason: the generator now writes three faces, and the stale-table row ran past the default timeout on a loaded machine. It has 60 seconds. It asserts the same thing. The other rows call the width with the reading face by name, through one local helper.
- coverage: this file. Red when the generator's digit rule is changed and the table is not regenerated.
- reviewer: qse

TEST-CHANGE: `packages/apps/commise/ui/src/lineFit/__tests__/webLineFit.test.ts` blob=3700fd5de9c8df7265ccc7cba2dde09f7ddc834f

- kind: assertionEdit
- reason: the px to em helper takes the role, so its row names it and asks for two roles. The segment rows pass the reading role through one local helper.
- coverage: this file, and `packages/apps/commise/ui/src/lineFit/__tests__/fitLineCooking.test.ts`. Red when a segment is broken in another face than its role's.
- reviewer: qse
