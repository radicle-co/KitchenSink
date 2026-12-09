-- 0101 — a bulk-import item can store the statement "From another person" (S004-F, ADR-0108 amending ADR-0072 §9).
--
-- The stored statement vocabulary moves from two kinds to three: `statement_kind` may now be `fromPerson`, which carries no
-- citation and no source kind, as `authored` does. The save path already passes the kind through to the recipe's
-- `statement_kind`; only this table refused it. Nothing calls `/api/v1/import` yet, so the new kind is unreachable.
--
-- Expand-only (ADR-0035): the running release writes only the two old kinds and the wider CHECK accepts them. Both CHECKs
-- are added NOT VALID, which binds every new write at once; 0102 scans the existing rows under a lighter lock (the pattern of
-- 0084 and 0085). The column CHECK was named by PostgreSQL's own rule in 0059, so a database with another name fails loudly
-- on the DROP (no IF EXISTS, on purpose).
--
-- ⚠️ Bounded wait: ALTER TABLE takes ACCESS EXCLUSIVE on the table. A deploy that cannot take it in 5 s fails and a re-run
-- retries it (`migrationLockTimeout.test.ts` holds the rule).
SET LOCAL lock_timeout = '5s';

ALTER TABLE recipe_import_items
    DROP CONSTRAINT recipe_import_items_statement_kind_check;

ALTER TABLE recipe_import_items
    ADD CONSTRAINT recipe_import_items_statement_kind_check
        CHECK (statement_kind IN ('authored', 'source', 'fromPerson')) NOT VALID;

-- "From another person" carries no citation and no source kind, like "I wrote this".
ALTER TABLE recipe_import_items
    ADD CONSTRAINT recipe_import_items_statement_from_person
        CHECK (statement_kind IS DISTINCT FROM 'fromPerson' OR (citation IS NULL AND source_kind IS NULL)) NOT VALID;
