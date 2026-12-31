# Test change: a create of an import names its channel

TEST-CHANGE: `packages/services/recipe-service/src/import/__tests__/importService.test.ts` blob=aaadb36c2d2ee710b01df65265a2608bafe7c309

- kind: assertionEdit
- reason: a create now always names the channel of its items, so the expected call carries `bulk` as a third argument.
- coverage: this file, stricter than before. The row for a later request keeps its two exact arguments.
- reviewer: qse
