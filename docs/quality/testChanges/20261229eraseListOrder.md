# Test change: the erase dialog lists recipes by creation date

TEST-CHANGE: `packages/apps/commise/web/src/components/auth/__tests__/accountEraseReads.test.tsx` blob=8585aafbedd33865e4536a143030c2aee80fe49e

- kind: assertionEdit
- reason: the list is now asked for by creation date, which is part of the key of the query. The finder uses the new key.
- coverage: this file. No assertion changes. With the old key the rows that read the query's state go red.
- reviewer: qse

TEST-CHANGE: `packages/apps/commise/mobile/tests/screens/AccountDangerZoneReads.native.test.tsx` blob=68f9f94b0fe12a4e348976ffbde634d7245bb8f4

- kind: assertionEdit
- reason: the list is now asked for by creation date, which is part of the key of the query. The finder uses the new key.
- coverage: this file. No assertion changes. With the old key the rows that read the query's state go red.
- reviewer: qse

TEST-CHANGE: `packages/clients/recipe-service/src/__tests__/hooks.queries.test.ts` blob=9d33cd4573645026acd69697c2aedca29ef76902

- kind: assertionEdit
- reason: the arguments of each page now name the order.
- coverage: this file. The assertion is stricter: it also pins the order.
- reviewer: qse

TEST-CHANGE: `packages/services/recipe-service/src/photos/dal/__tests__/photos.dal.test.ts` blob=9c4f509584b321031a4a31eda58f95c8707b454a

- kind: specialCase
- reason: its local helper that reads the sort terms from the query is now the shared one, which fails when no call sorted.
- coverage: this file. No assertion changes.
- reviewer: qse
