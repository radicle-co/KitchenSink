# Test change: edited assertions for the unbound-method lint rule

TEST-CHANGE: `packages/apps/commise/ui/src/sectionSwitch/__tests__/SectionSwitch.test.tsx` blob=a62c7abc67e21473e79901a700634fdbbd2a976c

- kind: assertionEdit
- reason: two assertions read the scroll mock itself, not the method on the heading. A new assertion in each test names the heading that scrolled.
- coverage: this file. Red when the jump scrolls to the end of the section and ignores reduced motion, and when another element scrolls.
- reviewer: qse

TEST-CHANGE: `packages/apps/commise/ui/src/testing/__tests__/boundingRects.test.ts` blob=09e63e97283c23298f03038519bc66b5e40d262c

- kind: assertionEdit
- reason: the assertion compares the whole property descriptor, so the test no longer holds an unbound method.
- coverage: this file. Red when the returned function does not put the original back.
- reviewer: qse

TEST-CHANGE: `packages/services/recipe-service/src/ingredients/__tests__/ingredientFoodNutrition.controller.test.ts` blob=c19d240885f04d9c34deef585ad639073877da46

- kind: assertionEdit
- reason: the test reads the route handler through `handlerOf`, which returns the same function as the prototype.
- coverage: this file. Red when the create route loses its write limit.
- reviewer: qse

TEST-CHANGE: `packages/services/recipe-service/src/recipes/__tests__/recipeIngredients.composition.test.ts` blob=0b4b0552184387f2be7304123829b0aa5495103f

- kind: assertionEdit
- reason: five assertions read the recorded calls through `vi.mocked(double).method` in place of `vi.mocked(double.method)`. The expected values are the same.
- coverage: this file. Red when the lookup asks for one more id, when a line loses its display text, when a variant line loses its parts, and when a root line gains parts.
- reviewer: qse

TEST-CHANGE: `packages/services/recipe-service/src/recipes/__tests__/recipeNutritionBatch.controller.test.ts` blob=cd9169ada690050f2e5148f0e627a7567004e696

- kind: assertionEdit
- reason: the test reads the route handlers through `handlerOf`, which returns the same function as the prototype.
- coverage: this file. Red when the batch route loses its erasure-lock exemption or gains a write limit, and when the create route loses its write limit.
- reviewer: qse

TEST-CHANGE: `packages/tools/local-sandbox/bin/__tests__/localSettings.test.ts` blob=f814779ca6a02b6dedade9ffd22c621b92b6e1b4

- kind: assertionEdit
- reason: two assertions call `avdImage` on its object, not on a copy taken off the object.
- coverage: this file. Red with another system image in `localMaestro.sh`.
- reviewer: qse
