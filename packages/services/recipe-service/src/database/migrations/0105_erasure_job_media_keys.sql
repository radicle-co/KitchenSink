-- 0105 — the media keys an erasure job has removed: `{ "<recipe id>": "<recipe media key>" | null }`.
--
-- A file of its own, and 0106 is the other, because the runner commits each file by itself. One transaction that
-- locks both `account_erasure_jobs` and `recipes` can deadlock in either order: `recipes` first against a running
-- erasure, `account_erasure_jobs` first against a running test reset (the reset writes `recipes`, and the statement
-- records' trigger then reads the jobs). Neither file holds both locks. This one alone is harmless: a nullable
-- column that nothing reads yet.
--
-- The lock limit makes a blocked deploy fail instead of stopping every read behind it; a person runs it again.

SET LOCAL lock_timeout = '5s';

ALTER TABLE account_erasure_jobs ADD COLUMN removed_media_keys jsonb;

ALTER TABLE account_erasure_jobs ADD CONSTRAINT erasure_jobs_removed_media_keys_check CHECK (
    removed_media_keys IS NULL OR jsonb_typeof(removed_media_keys) = 'object');
