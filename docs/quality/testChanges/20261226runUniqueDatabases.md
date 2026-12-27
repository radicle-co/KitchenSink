# Test change: every LOCAL e2e run names its own databases

TEST-CHANGE: `packages/tools/service-test-harness/tests/e2e/roleDatabase.e2e.test.ts`

- kind: delete
- reason: The case "REPORTS a database owned by someone else instead of rebuilding it" is gone. It guarded a database that an earlier run left behind under the same name. A run-unique name has no earlier owner, and the check it covered (`databaseOwner.ts`) is deleted.
- coverage: `packages/tools/service-test-harness/src/__tests__/runDatabases.test.ts` proves that a name without the run's token is refused, and `packages/tools/service-test-harness/tests/e2e/runDatabases.e2e.test.ts` proves that a run drops its own databases only. Both files failed before the module existed.
- reviewer: the owner

TEST-CHANGE: `packages/tools/service-test-harness/src/__tests__/roleDatabase.test.ts`

- kind: assertionEdit
- reason: The refusal now tells the reader to use `runDatabaseName`, so the test looks for that text instead of `_test`.
- coverage: `packages/tools/service-test-harness/src/__tests__/roleDatabase.test.ts`, the same case.
- reviewer: the owner

TEST-CHANGE: `packages/tools/repoGuards/__tests__/dropDatabaseAuthority.test.ts`

- kind: specialCase
- reason: The LOCAL e2e teardown is a second file that can issue `DROP DATABASE`. It drops only names that carry one run's token, on a loopback server.
- coverage: `packages/tools/repoGuards/__tests__/dropDatabaseAuthority.test.ts` still compares the set by equality. It failed when the statement moved to a file the list did not name.
- reviewer: the owner

TEST-CHANGE: `packages/infra/global/tests/e2e/perPrDatabaseReaper.e2e.test.ts`

- kind: loosen
- reason: The suite no longer creates the base database `kitchensink_food` and checks that it survives, because that name is fixed and two runs would share it. The role census checks count only this run's roles. The other names became this run's own.
- coverage: `packages/infra/global/tests/e2e/perPrDatabaseReaper.e2e.test.ts`, "matches no base: the pattern for %s refuses the base itself", asks PostgreSQL about the pattern for every base. `packages/infra/global/__tests__/perPrDatabaseScope.test.ts` proves that the reaper refuses each base.
- reviewer: the owner

TEST-CHANGE: `packages/infra/global/tests/e2e/dbBootstrap.e2e.test.ts`

- kind: assertionEdit
- reason: The fixed database and role names in the assertions became this run's own names. What each assertion checks did not change.
- coverage: `packages/infra/global/tests/e2e/dbBootstrap.e2e.test.ts`, the same cases.
- reviewer: the owner

TEST-CHANGE: `packages/infra/global/tests/e2e/seederBootstrap.e2e.test.ts`

- kind: assertionEdit
- reason: The fixed database and role names in the assertions became this run's own names. What each assertion checks did not change.
- coverage: `packages/infra/global/tests/e2e/seederBootstrap.e2e.test.ts`, the same cases.
- reviewer: the owner

TEST-CHANGE: `packages/tools/repoGuards/tests/e2e/dbRoleModel.e2e.test.ts`

- kind: assertionEdit
- reason: The fixed database and role names in the assertions became this run's own names. What each assertion checks did not change.
- coverage: `packages/tools/repoGuards/tests/e2e/dbRoleModel.e2e.test.ts`, the same cases.
- reviewer: the owner

TEST-CHANGE: `packages/tools/repoGuards/tests/e2e/tablePolicy.e2e.test.ts`

- kind: assertionEdit
- reason: The fixed database and role names in the assertions became this run's own names. What each assertion checks did not change.
- coverage: `packages/tools/repoGuards/tests/e2e/tablePolicy.e2e.test.ts`, the same cases.
- reviewer: the owner

TEST-CHANGE: `packages/services/food-service/tests/e2e/migrate.e2e.test.ts`

- kind: assertionEdit
- reason: The base name in the assertion now comes from production code (`BASE_FOOD_DATABASE_NAME`) instead of a copy.
- coverage: `packages/services/food-service/tests/e2e/migrate.e2e.test.ts`, the same cases.
- reviewer: the owner

TEST-CHANGE: `packages/services/food-service/tests/e2e/perPrDatabaseCreation.e2e.test.ts`

- kind: assertionEdit
- reason: The base name comes from production code, and the per-PR names became this run's own.
- coverage: `packages/services/food-service/tests/e2e/perPrDatabaseCreation.e2e.test.ts`, the same cases.
- reviewer: the owner

TEST-CHANGE: `packages/services/food-service/tests/e2e/seederRole.e2e.test.ts`

- kind: assertionEdit
- reason: The fixed database and role names in the assertions became this run's own names. What each assertion checks did not change.
- coverage: `packages/services/food-service/tests/e2e/seederRole.e2e.test.ts`, the same cases.
- reviewer: the owner
