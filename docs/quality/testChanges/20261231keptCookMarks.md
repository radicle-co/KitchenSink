# Test change: the recipe page keeps cook marks and servings in the kept session (0003 T2b)

TEST-CHANGE: `packages/apps/commise/features/recipes/src/detail/__tests__/cookMarks.test.ts` blob=absent

- kind: delete
- reason: the module it tests is removed; the kept session holds cook marks.
- coverage: keptCommands, keptRecord and keptRecordFormat tests (twin lines, newer keys, Undo union, no-op writes, stored form).
- reviewer: qse

TEST-CHANGE: `packages/apps/commise/features/recipes/src/detail/__tests__/cookMarksStore.test.ts` blob=absent

- kind: delete
- reason: the module it tests is removed; the kept store replaces it.
- coverage: keptSessionStore tests (another cook, sign-out, loading, refused storage). An emptied page entry now stays until the 24 hours of ADR-0094 end.
- reviewer: qse

TEST-CHANGE: `packages/apps/commise/features/recipes/src/detail/__tests__/cookMarksBackend.test.ts` blob=absent

- kind: delete
- reason: both backends are removed; the kept store port replaces them.
- coverage: keptSessionStore and keptRecord tests (refused storage, unreadable values).
- reviewer: qse

TEST-CHANGE: `packages/apps/commise/features/recipes/tests/__integration__/cookMarksClearUndo.integration.test.ts` blob=absent

- kind: delete
- reason: the store it drives is removed.
- coverage: cookMarksKeptStore integration test over the real kept store (Clear, Undo, reload); useCookMarks test (one line shared by page and cooking).
- reviewer: qse

TEST-CHANGE: `packages/apps/commise/features/recipes/src/detail/__tests__/useServingScale.test.tsx` blob=48eccb66facc236ab5a4363c6ac4528ef8402dc6

- kind: delete
- reason: the serving-count module store is removed with its rows.
- coverage: the useServingScale rows in this file, with a new row for the clamp on write.
- reviewer: qse

TEST-CHANGE: `packages/apps/commise/features/recipes/src/detail/__tests__/useCookMarks.test.tsx` blob=93aa9bb61b65b94894c4cd9eef6cfaaf26ddf0fa

- kind: assertionEdit
- reason: the hook reads the kept session; the sign-out row left the hook.
- coverage: keptSessionStore sign-out rows ("null removes all", "sign-out removes every cook's key").
- reviewer: qse

TEST-CHANGE: `packages/apps/commise/features/recipes/src/session/__tests__/deviceSession.test.tsx` blob=f17cf909a171e58928f0740578974b8d5315de11

- kind: assertionEdit
- reason: no cook marks live in sessionStorage any more.
- coverage: the kept.clear rows; the reload rows now assert kept.clear for the cook who ended.
- reviewer: qse

TEST-CHANGE: `packages/apps/commise/features/recipes/src/session/__tests__/RecipeServicesTree.test.tsx` blob=783cebb0e58b005db3552cef4aeaf934b95c1ee0

- kind: assertionEdit
- reason: the marks provider is removed.
- coverage: the order recipe, food, child stays asserted; "hands the kept store the raw cook" proves the cook.
- reviewer: qse

TEST-CHANGE: `packages/apps/commise/web/src/components/auth/__tests__/signOutEndsDeviceSession.test.tsx` blob=7982f5f263326f9382f8b5bd19fd932e983fec05

- kind: assertionEdit
- reason: sign-out no longer has per-tab cook marks to remove.
- coverage: the row on cook.v2 before the leave is unchanged; the unproven sign-out row now reads the cook.v2 record.
- reviewer: qse

TEST-CHANGE: `packages/apps/commise/web/src/components/recipes/__tests__/deviceSession.test.ts` blob=35b1e8069dbff8a9f0010a17573639d1ad459003

- kind: assertionEdit
- reason: the cook.v1 key no longer exists.
- coverage: the drafts half of the row stays.
- reviewer: qse

TEST-CHANGE: `packages/apps/commise/features/recipes/src/cook/__tests__/cookSurface.test.ts` blob=1ecfdf5566ba564fbd0e877a8470229b4c061ef4

- kind: assertionEdit
- reason: CookMarksProvider is no longer exported.
- coverage: every other name in the list is unchanged.
- reviewer: qse

TEST-CHANGE: `packages/apps/commise/features/recipes/src/cook/__tests__/cookSurface.native.test.tsx` blob=dd8df53eedef109b1e178308dd744c859a632628

- kind: assertionEdit
- reason: CookMarksProvider is no longer exported.
- coverage: every other name in the list is unchanged.
- reviewer: qse

TEST-CHANGE: `packages/apps/commise/mobile/tests/screens/RecipeDetailScreen.native.test.tsx` blob=e34622df70462c4fa1c3ad116e70f31c027fa9c2

- kind: specialCase
- reason: the kept store applies a tick after a turn, so two unchanged values are awaited.
- coverage: this row; the same expected values.
- reviewer: qse

TEST-CHANGE: `packages/apps/commise/features/recipes/src/session/kept/__tests__/keptCommands.test.ts` blob=4546650ad6dbf3511544ede6519ed7b464a9da7f

- kind: assertionEdit
- reason: the page's step command now moves a session's step, so the row "never touches a session" changed.
- coverage: this file (a step on a session moves only the step; remove writes nothing) and the held-store row in useCookMarks.test.tsx, red before the reducer change.
- reviewer: qse
