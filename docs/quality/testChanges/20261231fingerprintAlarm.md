# Test change: the recipe service stack has one more alarm (003B-P4a)

TEST-CHANGE: `packages/services/recipe-service/infra/__tests__/RecipeServiceStack.test.ts` blob=0d07ea4e2ad88a4af50dcbcaec8d2ef4b22eda00

- kind: assertionEdit
- reason: the stack has a third alarm, on a failed fingerprint check, so the two rows that count every alarm on the
  topic and on the stage expect three.
- coverage: this file. The alarm's own row pins its name, metric, statistic, threshold, operator and topic, and is red
  with the alarm removed or with the operator "greater than".
- reviewer: qse

TEST-CHANGE: `packages/tools/repoGuards/__tests__/alarmFeatureFlag.test.ts` blob=0487e2de59afb8871f4d9e9394a18b8ae5602cec

- kind: assertionEdit
- reason: the repository has one more alarm, `FingerprintCheckFailedAlarm`, so the exact alarm count is 46.
- coverage: this file. The count stays exact.
- reviewer: qse
