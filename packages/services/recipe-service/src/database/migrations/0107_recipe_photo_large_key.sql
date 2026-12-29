-- 0107 — a recipe photo can name its large copy (003A-PHOTO1B).
--
-- Expand-only (ADR-0035): the running release writes no `large_key`, and NULL satisfies the CHECK. So "has a copy" is
-- one question, `thumbnail_key IS NOT NULL`. The CHECK is added NOT VALID, which binds every new write at once; 0108
-- scans the existing rows under a lighter lock. No row is filled.
--
-- ⚠️ Bounded wait: ALTER TABLE takes ACCESS EXCLUSIVE on the table. A deploy that cannot take it in 5 s fails and a re-run
-- retries it (`migrationLockTimeout.test.ts` holds the rule).
SET LOCAL lock_timeout = '5s';

ALTER TABLE recipe_photos ADD COLUMN large_key text;

ALTER TABLE recipe_photos
    ADD CONSTRAINT recipe_photos_large_needs_small
        CHECK (large_key IS NULL OR thumbnail_key IS NOT NULL) NOT VALID;
