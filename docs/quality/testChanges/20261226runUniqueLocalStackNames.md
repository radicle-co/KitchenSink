# Test change: every LOCAL e2e run names its own queues, buckets and tables

TEST-CHANGE: `packages/tools/service-test-harness/tests/e2e/runDatabases.e2e.test.ts`

- kind: assertionEdit
- reason: The interrupt case now also waits for the queue, the bucket and the table to go. The other cases gained assertions and lost none.
- coverage: `packages/tools/service-test-harness/tests/e2e/runDatabases.e2e.test.ts`, the same four cases. All four failed when the drop did not delete on LocalStack.
- reviewer: the owner

TEST-CHANGE: `packages/services/recipe-service/tests/e2e/account/testReset.e2e.test.ts`

- kind: assertionEdit
- reason: The three queue checks read this run's own queue. What each one expects did not change.
- coverage: `packages/services/recipe-service/tests/e2e/account/testReset.e2e.test.ts`, the same cases.
- reviewer: the owner

TEST-CHANGE: `packages/services/recipe-service/tests/e2e/photos/delete.e2e.test.ts`

- kind: assertionEdit
- reason: The four object checks read this run's own bucket. What each one expects did not change.
- coverage: `packages/services/recipe-service/tests/e2e/photos/delete.e2e.test.ts`, the same cases.
- reviewer: the owner

TEST-CHANGE: `packages/services/food-service/tests/e2e/messageSubstrate.e2e.test.ts`

- kind: delete
- reason: The case "accepts the table name the infrastructure helper composes" is gone. The suite never called that helper, so the case passed whatever name the helper composed.
- coverage: `packages/services/food-service/tests/e2e/messageSubstrate.e2e.test.ts`, "persists the message, and every field survives the round trip", writes to the same table. No test sends the helper's name to a real `CreateTable`, and none did before.
- reviewer: the owner
