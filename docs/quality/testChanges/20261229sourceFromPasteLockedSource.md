# Test change: the paste-source flow reopens a locked source

TEST-CHANGE: `packages/apps/commise/mobile/.maestro/recipes/sourceFromPaste.yaml` blob=4bcb1ec53d0349cfc84ccd885df137e8c9179377

- kind: assertionEdit
- reason: The second half of the flow removed a saved source and read "Source removed." A saved source is now locked (ADR-0095). The reopened Source row says "The source of this recipe can’t be changed." and has no Remove control. The half now scrolls to the locked line and asserts it. It then asserts that "Remove source" is not visible while the row is on screen. Last, it asserts the Public refusal. The first half removes a source before the recipe is saved, and it is unchanged.
- coverage: `RecipeSourceField.native.test.tsx`, "locked: the site opens in the browser, with the address, the reason, and no field and no Remove". On the phone, the flow is red at the old head (iOS run 2026-12-28T18-09-56-956Z-1714242). It is green on iOS and Android at the new head (runs 2026-12-29T02-14-22-744Z-2205261 and 2026-12-29T02-30-40-282Z-2614062). A planted copy that asserts "Remove source" visible fails (run 2026-12-29T04-03-06-004Z-2638141).
- reviewer: qse
