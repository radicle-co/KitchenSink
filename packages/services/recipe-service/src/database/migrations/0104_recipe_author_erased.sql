-- 0104 — the erasure marker: a recipe whose cook erased their account (003A-FR-030).
--
-- Expand only: the column has a default, so the previous release writes and reads as before. Every
-- existing row is false, so the CHECK cannot fail on existing data. A marked recipe is owned by an
-- erasure token and names no author. "Set once, never cleared" is not enforced here: it is owed by
-- the change that ships the writer.

SET LOCAL lock_timeout = '5s';

ALTER TABLE recipes ADD COLUMN author_erased boolean NOT NULL DEFAULT false;

ALTER TABLE recipes ADD CONSTRAINT recipes_author_erased_is_anonymous CHECK (
    NOT author_erased
    OR (owner_id ~ '^erased_[0-9a-f]{32}$' AND author_handle IS NULL AND author_username IS NULL));
