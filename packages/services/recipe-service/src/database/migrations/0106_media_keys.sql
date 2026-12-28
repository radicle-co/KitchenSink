-- 0106 — random media keys: one for every recipe and one for every cook with a recipe.
--
-- They name a second form of an object's prefix, `recipes/{owner media key}/{recipe media key}/` (ADR-0064).
-- This file never names `account_erasure_jobs`; see 0105 for why there are two files.
--
-- `owner_media_keys` has NO time column: a time would record when the cook first saved a recipe, and nothing
-- needs it.
--
-- A trigger and not service code, because the previous release still inserts recipes while this deploys, and
-- there are several insert paths. It is created before the fill, so no recipe falls between the two. Two first
-- recipes of one cook at the same time: `ON CONFLICT DO NOTHING` waits for the first.
--
-- The new column's default rewrites `recipes` under a lock. The lock limit makes a blocked deploy fail instead of
-- stopping every read behind it; a person runs it again.
--
-- No GRANT: the runner's default privileges cover a new table (0058's header).

SET LOCAL lock_timeout = '5s';

CREATE TABLE owner_media_keys (
    owner_id  varchar(255) PRIMARY KEY,
    media_key uuid NOT NULL DEFAULT gen_random_uuid() UNIQUE
);

ALTER TABLE recipes ADD COLUMN media_key uuid NOT NULL DEFAULT gen_random_uuid();

ALTER TABLE recipes ADD CONSTRAINT recipes_media_key_key UNIQUE (media_key);

CREATE FUNCTION recipes_give_owner_media_key() RETURNS trigger AS $$
BEGIN
    INSERT INTO owner_media_keys (owner_id) VALUES (NEW.owner_id) ON CONFLICT (owner_id) DO NOTHING;
    RETURN NULL;
END;
$$ LANGUAGE plpgsql SET search_path = pg_catalog, public, pg_temp;

CREATE TRIGGER recipes_owner_media_key AFTER INSERT ON recipes
    FOR EACH ROW EXECUTE FUNCTION recipes_give_owner_media_key();

INSERT INTO owner_media_keys (owner_id) SELECT DISTINCT owner_id FROM recipes ON CONFLICT DO NOTHING;
