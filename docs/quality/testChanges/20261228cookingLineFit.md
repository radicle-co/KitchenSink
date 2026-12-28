# Test change: cooking lines are fitted to their row (CL-651)

At large text a cooking line now keeps every word whole. The native row is split into a checkbox and two layouts, and
the pattern register follows that split.

## The native row's rows

TEST-CHANGE: `packages/apps/commise/features/cooking/src/__tests__/CookingLineRow.native.test.tsx`

- kind: specialCase
- reason: The row now takes the role and the words as the step fitted them, and it no longer takes `emphasis`. The
  checkbox is its own component around a layout. A local helper composes the two under the old names. No `expect` line
  changed its value. One block is new.
- coverage: the same file.
- reviewer: qse

## The native row lengths

TEST-CHANGE: `packages/apps/commise/features/cooking/src/__tests__/CookingLineRow.fit.test.tsx`

- kind: delete
- reason: A row that restated two constants was added and removed inside this PR. A row that compares each length with
  its spacing token replaces it.
- coverage: `packages/apps/commise/features/cooking/src/__tests__/CookingStep.fit.native.test.tsx`, "the native row
  lengths". It fails when a number and its token differ.
- reviewer: qse

## The pattern register

TEST-CHANGE: `packages/tools/repoGuards/__tests__/patternRegister.test.ts`

- kind: specialCase
- reason: The lists follow the split. The ref moved to `LineCheckbox`, so its `REF_SITES` key moved with it. The native
  `CookingLineRow` no longer uses a ref or nests children in our components, so its key left `TRIGGER4_PENDING`, a list
  that only shrinks. `CookingStep` joined `MIXED_KIND_IDS`, because the native step body picks the line layout and the
  web leaf stays `render`. No assertion changed.
- coverage: the same file. The tests that read these lists failed before the edit and pass after it.
- reviewer: qse
