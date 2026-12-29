-- 0108 — validate the CHECK that 0107 added as NOT VALID (003A-PHOTO1B).
--
-- A file of its own, so the scan does not run under 0107's ACCESS EXCLUSIVE lock: `VALIDATE CONSTRAINT` takes only
-- SHARE UPDATE EXCLUSIVE, and reads and writes carry on while it runs.
--
-- ⚠️ `lock_timeout`: SHARE UPDATE EXCLUSIVE still waits behind a running `ALTER TABLE` or VACUUM. A deploy that cannot
--   take it in 5 s fails and a re-run retries it (`migrationLockTimeout.test.ts` holds the rule).

SET LOCAL lock_timeout = '5s';

ALTER TABLE recipe_photos VALIDATE CONSTRAINT recipe_photos_large_needs_small;
