# Test change: identity gets the table `age_assurances`

TEST-CHANGE: `packages/services/identity-webhooks/src/handlers/__tests__/tombstoneSweep.test.ts` blob=899ceaf32c0d00c7764be4d5faa36200031c09ca

- kind: assertionEdit
- reason: the account erasure deletes from one more table, so the number of deletes goes from 3 to 4.
- coverage: this file for the number, `eraseIdentityRow.test.ts` for the names, and `eraseIdentity.e2e.test.ts` for the rows of the right account.
- reviewer: qse

TEST-CHANGE: `packages/shared/identity-db/src/__tests__/eraseIdentityRow.test.ts` blob=ea4725c21b570bfd2da517d9e730a7ecbcb78255

- kind: assertionEdit
- reason: the exact list of tables that the erasure deletes from gains `age_assurances`.
- coverage: this file. The list is exact, so a missing table and a table too many both fail.
- reviewer: qse

TEST-CHANGE: `packages/services/identity/src/types/schema/__tests__/storageCapacity.test.ts` blob=2b42c4e50b766d28d35d1a18be22de2210bf259c

- kind: assertionEdit
- reason: the new column `floor_met` is a whole number with a bound, so the exact list of such columns gains it, with the reason why no request can overflow it.
- coverage: this file. The list is exact, so a bounded column that is not named still fails.
- reviewer: qse

TEST-CHANGE: `packages/services/identity/tests/e2e/migrate.e2e.test.ts` blob=4df2c36cec217b707e42dafe1cb7718fbcd48d40

- kind: fixtureEdit
- reason: the list of the tables that the package declares gains `age_assurances`.
- coverage: this file. No assertion changes.
- reviewer: qse

TEST-CHANGE: `packages/services/identity-webhooks/tests/support/roleDb.ts` blob=a8d19a4fdaff018a580198ca05d93974202aa493

- kind: fixtureEdit
- reason: the reset between two tests also empties `age_assurances`.
- coverage: the LOCAL e2e files of this package, which start from empty tables.
- reviewer: qse

TEST-CHANGE: `packages/tools/repoGuards/__tests__/specTableCollisions.test.ts` blob=9d92429275213c6d13c574214a4d56ee36551acd

- kind: specialCase
- reason: the table stands in the package that declares it and in the migration that creates it, as `settings` does. The list of such pairs gains it by name.
- coverage: this file. A table with another pair of owners, or one that is not named, still fails.
- reviewer: qse

TEST-CHANGE: `packages/services/identity/tests/e2e/migration0017OverExistingRows.e2e.test.ts` blob=93f041b55fb254a198d207d981f4c4934b55787b

- kind: fixtureEdit
- reason: the test first builds the schema as it was at migration 0016. The service's runner expects every table of today, and `age_assurances` does not exist at 0016, so this first step calls `applyMigrations` with the table `users`.
- coverage: this file. The step under test still goes through the service's runner, and no assertion changes.
- reviewer: qse
