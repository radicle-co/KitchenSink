# Test change: the recipe service stack has one more alarm (003B-P4a)

TEST-CHANGE: `packages/services/recipe-service/infra/__tests__/RecipeServiceStack.test.ts` blob=aff868b22db2dd1b7d76a67084ae6284f4acab84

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

TEST-CHANGE: `packages/services/recipe-service/__tests__/integration/publicVersion/answersOfToday.integration.test.ts` blob=eba23031e90eb6ee2de92c3661d22f2d4cfd730a

- kind: assertionEdit
- reason: a bulk create names its channel, so the expected call has `bulk` as its third argument.
- coverage: this file, stricter than before.
- reviewer: qse
