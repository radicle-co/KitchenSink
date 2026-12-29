# Test change: quantityRange reaches the range controls with the keypad up (#566)

TEST-CHANGE: `packages/apps/commise/mobile/.maestro/recipes/quantityRange.yaml` blob=7e2dc157f5e10a1ac9202606bab50cecf9acb7bc

- kind: assertionEdit
- reason: With the keypad up, `Add a range` and `Remove range` are below the visible part of the ingredient sheet, and one
  swipe reaches them. The owner ruled on 2026-12-26 to keep the scroll and fix the test. The flow now swipes inside the
  sheet with the keypad up, asserts that the control starts above the footer, taps it, and asserts what the tap did:
  `Amount, up to` appears after the first tap, and `Add a range` is back with no `Amount, up to` after the second.
  `hideKeyboard` before `Done` now runs on Android only, as in `ingredientRowEditor.yaml`, because on iOS it closed the
  ingredient sheet. iOS run 2026-12-27T03-29-33-150Z shows it: that run held two flows, and the second, a first draft with
  the swipe and with `hideKeyboard` on both platforms, was red at `Done` with the saved row on the page. No assertion is
  dropped.
- coverage: the flow itself, green on Android and iOS through `maestro:lanes` at `831f9a006`; the only later edit to the
  flow is a comment. Before that, one Android run (2026-12-27T06-25-25-163Z) and one iOS run (2026-12-27T06-47-41-380Z) each
  held three copies: the flow, green, and two planted defects, each with one swipe removed so that the control stays out
  of reach. Without the first swipe: red on Android at `Add a range` above the footer, and red on iOS at `Amount, up to`,
  because the tap landed on `Done`. Without the second swipe: red on both at `Remove range` above the footer. The flow as
  it is on main is red on Android at `Add a range` (2026-12-27T03-05-03-745Z) and on iOS at `Amount, up to` (the first flow
  of run 2026-12-27T03-29-33-150Z). Adding and removing a range in the native component is covered by
  `packages/apps/commise/features/recipes/src/form/__tests__/RecipeIngredientsFields.native.test.tsx`.
- reviewer: qse
