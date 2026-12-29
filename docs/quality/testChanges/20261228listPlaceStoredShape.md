# A stored list read in a test has the shape of a real one

The delete write now takes its page type from the list read, so a stored list holds rows and a total. Each file below
stores `{ data: [], total: 0 }` where it stored `[]` under a recipe list key. No expected value changes.

- TEST-CHANGE: `packages/apps/commise/query/src/__tests__/recipeWriteCacheObserver.test.tsx`
- TEST-CHANGE: `packages/apps/commise/query/tests/__integration__/offlineWritePath.integration.test.tsx`
- TEST-CHANGE: `packages/clients/recipe-service/src/__tests__/utils/cacheProbes.ts` (every probe is seeded with an
  empty page's fields; the rows read only the out-of-date mark)
