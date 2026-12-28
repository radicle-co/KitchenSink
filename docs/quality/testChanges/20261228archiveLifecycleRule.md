# Test change: the archive storage has the photo storage's rule

TEST-CHANGE: `packages/infra/global/__tests__/mediaDelivery.test.ts`

- kind: assertionEdit
- reason: archived recipe versions no longer expire, and the archive storage has the same rule for deleted files as the photo storage. The test for the old end date is replaced by the whole expected rule. The photo rule's test now compares the whole rule too.
- coverage: this file, for production and sandbox. The template test proves the rule and nothing more.
- reviewer: qse
