# Test change: the recipe service stack has one more alarm (003B-P4a)

TEST-CHANGE: `packages/services/recipe-service/infra/__tests__/RecipeServiceStack.test.ts` blob=aff868b22db2dd1b7d76a67084ae6284f4acab84

- kind: assertionEdit
- reason: the stack has a third alarm, on a failed fingerprint check, so the two rows that count every alarm on the
  topic and on the stage expect three.
- coverage: this file. The alarm's own row pins its name, metric, statistic, threshold, operator and topic, and is red
  with the alarm removed or with the operator "greater than".
- reviewer: qse
