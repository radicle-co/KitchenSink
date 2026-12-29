# Test change: the key of a web source names the page

TEST-CHANGE: `packages/services/recipe-service/src/recipes/domain/__tests__/sourceEvidence.test.ts` blob=cea71f1a819cf427466f03560d7969e2aca115e1

- kind: assertionEdit
- reason: the key of a source link no longer ends with a slash, so four expected keys lose it. The stored link does not change.
- coverage: this file, with one new row for a tracking parameter, and `sourceLinkKey.test.ts` for the whole rule.
- reviewer: qse
