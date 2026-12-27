# Test change: quantityRange reaches the range controls with the keypad up (#566)

TEST-CHANGE: `packages/apps/commise/mobile/.maestro/recipes/quantityRange.yaml`

- kind: assertionEdit
- reason: With the keypad up, `Add a range` and `Remove range` are below the visible part of the ingredient sheet, and one
  swipe reaches them. The owner ruled on 2026-12-26 to keep the scroll and fix the test. The flow now swipes inside the
  sheet with the keypad up, asserts that the control is visible, taps it, and asserts what the tap did: `Amount, up to`
  appears, then goes. `hideKeyboard` before `Done` now runs on Android only, as in `ingredientRowEditor.yaml`, because on
  iOS it closed the editor. No assertion is dropped.
- coverage: the flow itself. Local runs on main: Android run 2026-12-27T03-05-03-745Z, red at `tapOn Add a range`; iOS run
  2026-12-27T03-29-33-150Z, red at `tapOn Amount, up to`, because the tap landed on `Done`. The component tests
  `RecipeIngredientsFields.native.test.tsx` and `RecipeIngredientsFields.test.tsx` cover adding and removing a range.
- reviewer: qse
