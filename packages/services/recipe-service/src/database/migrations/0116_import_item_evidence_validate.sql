-- 0116 — validate the CHECKs that 0115 added as NOT VALID (T085).
--
-- A file of its own, so the scan does not run under 0115's ACCESS EXCLUSIVE lock: `VALIDATE CONSTRAINT` takes only
-- SHARE UPDATE EXCLUSIVE, and reads and writes carry on while it runs.
--
-- ⚠️ `lock_timeout`: SHARE UPDATE EXCLUSIVE still waits behind a running `ALTER TABLE` or VACUUM. A deploy that cannot
--   take it in 5 s fails and a re-run retries it (`migrationLockTimeout.test.ts` holds the rule).

SET LOCAL lock_timeout = '5s';

ALTER TABLE recipe_import_items VALIDATE CONSTRAINT recipe_import_items_evidence_paste;
ALTER TABLE recipe_import_items VALIDATE CONSTRAINT recipe_import_items_statement_wording_pair;
ALTER TABLE recipe_import_items VALIDATE CONSTRAINT recipe_import_items_statement_wording_stated;
