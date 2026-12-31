# Test change: the expiry write rule moves to recipe-core

TEST-CHANGE: `packages/services/recipe-workers/src/import/__tests__/publicVersionSweep.test.ts` blob=d5031033a13768f94823f8f6a1a36706266befd7

- kind: testRemoval
- reason: `expiryWrite` moves to recipe-core, so the service can use the same rule. Its rows move with it, unchanged.
- coverage: `packages/shared/recipe-core/src/publicVersion/__tests__/jobExpiry.test.ts`, with the same rows.
- reviewer: qse
