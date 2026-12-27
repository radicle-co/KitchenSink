# Test change: quantityRange reaches the range controls with the keypad up (#566)

TEST-CHANGE: `packages/apps/commise/mobile/.maestro/recipes/quantityRange.yaml`

- kind: assertionEdit
- reason: With the keypad up, `Add a range` and `Remove range` are below the visible part of the ingredient sheet, and one
  swipe reaches them. The owner ruled on 2026-12-26 to keep the scroll and fix the test. The flow now swipes inside the
  sheet with the keypad up, asserts that the control starts above the footer, taps it, and asserts what the tap did:
  `Amount, up to` appears after the first tap, and `Add a range` is back with no `Amount, up to` after the second.
  `hideKeyboard` before `Done` now runs on Android only, as in `ingredientRowEditor.yaml`, because on iOS it closed the
  editor (iOS run 2026-12-27T03-29-33-150Z, red at `Done` with the saved row on the page). No assertion is dropped.
- coverage: the flow itself, green on a local run on Android (2026-12-27T06-25-25-163Z) and on iOS
  (2026-12-27T06-47-41-380Z). The same two runs had two planted defects, each the flow with one swipe removed, so the
  control stays out of reach. Without the first swipe: red on Android at `Add a range` above the footer, and red on iOS at
  `Amount, up to`, because the tap landed on `Done`. Without the second swipe: red on both at `Remove range` above the
  footer. The flow on main is red on both (2026-12-27T03-05-03-745Z and 2026-12-27T03-29-33-150Z).
  `packages/apps/commise/features/recipes/src/form/__tests__/RecipeIngredientsFields.native.test.tsx` and
  `RecipeIngredientsFields.test.tsx` beside it cover adding and removing a range.
- reviewer: qse
