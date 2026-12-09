-- 0102 — validate the CHECKs that 0101 added as NOT VALID (S004-F).
--
-- 0101's `ALTER TABLE` holds ACCESS EXCLUSIVE until it commits, so a validating CHECK there would scan the table under that
-- lock. This file scans the existing rows in its own transaction, where `VALIDATE CONSTRAINT` takes only SHARE UPDATE
-- EXCLUSIVE: reads and writes carry on while it runs.
--
-- ⚠️ `lock_timeout`: SHARE UPDATE EXCLUSIVE still waits behind a running `ALTER TABLE` or VACUUM. A deploy that cannot
--   take it in 5 s fails and a re-run retries it (`migrationLockTimeout.test.ts` holds the rule).

SET LOCAL lock_timeout = '5s';

ALTER TABLE recipe_import_items VALIDATE CONSTRAINT recipe_import_items_statement_kind_check;
ALTER TABLE recipe_import_items VALIDATE CONSTRAINT recipe_import_items_statement_from_person;
