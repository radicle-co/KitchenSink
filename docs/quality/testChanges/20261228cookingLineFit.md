# Test change: cooking lines are fitted to their row (CL-651)

At large text no word of a cooking line is cut or broken unmarked. The native row is still the checkbox and takes the
same props as web. It now picks a hanging or an inline layout from its own width and text scale.

## The native row's rows

TEST-CHANGE: `packages/apps/commise/features/cooking/src/__tests__/CookingLineRow.native.test.tsx`

- kind: specialCase
- reason: The existing rows are unchanged. The `react-native` mock also sets the window width, so one new block can draw
  a narrow window. It is unset for every other row.
- coverage: the same file.
- reviewer: qse

## The pattern register

TEST-CHANGE: `packages/tools/repoGuards/__tests__/patternRegister.test.ts`

- kind: specialCase
- reason: The native `CookingLineRow` no longer nests element children in our components, so its key left
  `TRIGGER4_PENDING`, a list that only shrinks. It joined `MIXED_KIND_IDS`, because the native row picks its layout and
  the web leaf stays `render`. No assertion changed.
- coverage: the same file. With the old lists, the debt-list row and the mixed-kinds row fail.
- reviewer: qse
