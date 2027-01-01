# Test change: the policy is built once for each case

TEST-CHANGE: `packages/infra/bootstrap/__tests__/executionPolicyScoping.test.ts` blob=89e884c4287308a8bbae50b71e2ec0f94cb6533e

- kind: assertionEdit
- reason: two cases built the whole policy again for each action they asked about, which passed the time limit on CI.
- coverage: this file, unchanged. Same cases, assertions and time limit.
- reviewer: qse
