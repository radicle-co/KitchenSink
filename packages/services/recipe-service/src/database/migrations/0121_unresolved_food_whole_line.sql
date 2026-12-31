-- 0121 — a declared name records that it is a whole line, kept as written because no name was read from it (T054).
--
-- Expand-only (ADR-0035): the column has a constant default, so the running release's inserts keep working, and adding it
-- rewrites no row. The fact is on the declared name, not on the recipe's line: a line's `source_line` goes when its amount
-- is edited, and the name stays.
--
-- ⚠️ Bounded wait: ALTER TABLE takes ACCESS EXCLUSIVE on the table. A deploy that cannot take it in 5 s fails and a re-run
-- retries it (`migrationLockTimeout.test.ts` holds the rule).
SET LOCAL lock_timeout = '5s';

ALTER TABLE unresolved_foods
    ADD COLUMN is_whole_line boolean NOT NULL DEFAULT false;
