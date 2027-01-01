-- 0118 — public ids: one for every recipe, the only recipe id a public surface may carry.
--
-- `recipe_retired_public_ids` holds ids that ended. It has no recipe, no foreign key and no time, so nothing links
-- an ended id to a recipe.
--
-- A trigger and not service code, because the previous release still inserts recipes while this deploys, and there
-- are several insert paths. It has no `EXCEPTION` block: a recipe whose id cannot be made is not saved. It is
-- created before the fill, so no recipe falls between the two.
--
-- `LOCK TABLE` comes first. The foreign key and `CREATE TRIGGER` alone let a save's `SELECT ... FOR UPDATE` through;
-- that save then waits for this file at its `UPDATE` while the fill waits for the save's row, a deadlock. EXCLUSIVE
-- stops row locks and writes and lets reads go on. The lock limit makes a blocked deploy fail; a person runs it again.
--
-- No GRANT: the runner's default privileges cover a new table (0058's header).

SET LOCAL lock_timeout = '5s';

LOCK TABLE recipes IN EXCLUSIVE MODE;

CREATE TABLE recipe_public_ids (
    public_id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
    recipe_id uuid NOT NULL UNIQUE REFERENCES recipes (id) ON DELETE CASCADE
);

CREATE TABLE recipe_retired_public_ids (
    public_id uuid PRIMARY KEY
);

CREATE FUNCTION recipes_give_public_id() RETURNS trigger AS $$
BEGIN
    INSERT INTO recipe_public_ids (recipe_id) VALUES (NEW.id);
    RETURN NULL;
END;
$$ LANGUAGE plpgsql SET search_path = pg_catalog, public, pg_temp;

CREATE TRIGGER recipes_public_id AFTER INSERT ON recipes
    FOR EACH ROW EXECUTE FUNCTION recipes_give_public_id();

INSERT INTO recipe_public_ids (recipe_id) SELECT id FROM recipes;
