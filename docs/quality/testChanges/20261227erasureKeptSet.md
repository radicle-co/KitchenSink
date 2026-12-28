# Test change: the erasure keeps only the recipes that readers can open (016-ERASE2)

TEST-CHANGE: `packages/services/recipe-workers/src/handlers/__tests__/accountErasureWorker.test.ts`

- kind: assertionEdit
- reason: The kept set now excludes a recipe that the cook deleted, so the exact text of the rule has one term more. The
  line that forbade `deleted_at` in the delete statement is gone, because the rule now holds that term.
- coverage: the exact-text assertions in the same file. If the new term is dropped, reversed, or moved outside the
  negation, 3 of them fail. If the term is outside the negation, `tests/e2e/erasure/accountErasure.e2e.test.ts` also
  fails, because a deleted private recipe then stays.
- reviewer: qse

TEST-CHANGE: `packages/services/recipe-workers/tests/e2e/erasure/repeatedErasure.e2e.test.ts`

- kind: assertionEdit
- reason: The first repeated-erasure case now also holds a deleted public recipe. So the list of files after the failed
  run includes its two files. No file or row that the case proved before is dropped.
- coverage: the same case. If the new term is dropped from the rule, the case fails.
- reviewer: qse
