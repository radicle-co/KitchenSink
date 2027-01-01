# Test change: collectionsPagination is seeded by its reset, not by tapping (901-F)

TEST-CHANGE: `packages/apps/commise/mobile/.maestro/recipes/collectionsPagination.yaml` blob=ec5f38af24c1c7738c80369fe71a3ce8f50574e4

- kind: loosen
- reason: the flow no longer taps in 21 collections and no longer taps them away. Its reset creates them through the service, the next reset deletes every collection and the run's end purges the slot. The two closing asserts of the delete loop go with the loop.
- coverage: this flow keeps page 1 drawn, the target absent, Load more, the target visible and Load more gone. Deleting a collection is proved by `.maestro/recipes/collections.yaml`. Red when the flow runs with the `seeded` reset: no filler card appears.
- reviewer: qse

TEST-CHANGE: `packages/tools/e2e-seed/__tests__/worldResetPlan.test.ts` blob=4ff6ae33d649a9fe9a17d91ed1cd8da0779e418d

- kind: assertionEdit
- reason: the reset plan gained the `createCollections` field, so the exact plan comparisons name it, empty.
- coverage: this file. Red when a mode other than `collections` creates a collection, and red when the target is not first.
- reviewer: qse
