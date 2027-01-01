-- 0122 — a recipe from another person can be public with the cook's recorded confirmation (ADR-0109).
--
-- 1. `recipe_giver_permissions`: one row per act (`granted`, `revoked`, `namingWithdrawn`), one of each per recipe.
--    APPEND-ONLY BY TRIGGER, NOT BY GRANT, for the reason 0086 gives. The carve-outs are those of 0090: `recipe_id` to NULL
--    once the recipe is gone, and the erasure relabel of the actor. `family_ref` is written at the insert and never again, so
--    it keeps a family together when a copy link is gone. No column holds free text, a name or contact details.
-- 2. Who may take a grant is one function, `recipe_giver_grant_refusal`: the insert trigger calls it, and so can a reader of
--    the state, so the two cannot disagree.
-- 3. The read rule's fourth term goes through `recipe_from_person_unpermitted`. With no row in the table it answers what
--    `recipe_is_from_person` answered, so a schema ahead of its writers changes nothing.
-- 4. `recipes.giver_name`, allowed only under an open grant that names the giver (checked at commit).
-- 5. A cook's own copy of a recipe she stated as from another person takes its statement row with it.
--
-- Expand-only (ADR-0035): a new table, a nullable column with a NOT VALID CHECK (validated by 0123), functions and triggers.

SET LOCAL lock_timeout = '5s';
-- The table lock comes first: a save locks its row and then writes it, and would deadlock with locks taken step by step.
LOCK TABLE recipes IN ACCESS EXCLUSIVE MODE;

CREATE TABLE recipe_giver_permissions (
    id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
    recipe_ref uuid NOT NULL,
    recipe_id uuid REFERENCES recipes(id) ON DELETE SET NULL,
    family_ref uuid NOT NULL,
    act text NOT NULL,
    actor_account_id varchar(255) NOT NULL,
    recorded_at timestamptz NOT NULL,
    wording_version text,
    locale text,
    terms_version text,
    names_giver boolean,
    revoke_reason text,
    CONSTRAINT recipe_giver_permissions_act_check CHECK (act IN ('granted', 'revoked', 'namingWithdrawn')),
    CONSTRAINT recipe_giver_permissions_ref_matches CHECK (recipe_id IS NULL OR recipe_id = recipe_ref),
    CONSTRAINT recipe_giver_permissions_actor_shape CHECK (
        actor_account_id !~ '^erased_' OR actor_account_id ~ '^erased_[0-9a-f]{32}$'),
    CONSTRAINT recipe_giver_permissions_grant_fields CHECK (
        num_nonnulls(wording_version, locale, terms_version, names_giver) = CASE WHEN act = 'granted' THEN 4 ELSE 0 END),
    CONSTRAINT recipe_giver_permissions_revoke_fields CHECK ((act = 'revoked') = (revoke_reason IS NOT NULL)),
    CONSTRAINT recipe_giver_permissions_wording_check CHECK (wording_version ~ '^[a-z][A-Za-z0-9]*\.v[0-9]+$'),
    CONSTRAINT recipe_giver_permissions_locale_check CHECK (
        length(locale) BETWEEN 2 AND 35 AND locale ~ '^[A-Za-z]{2,3}(-[A-Za-z0-9]{1,8})*$'),
    CONSTRAINT recipe_giver_permissions_terms_check CHECK (length(terms_version) BETWEEN 1 AND 64),
    CONSTRAINT recipe_giver_permissions_reason_check CHECK (revoke_reason IN ('giverWithdrew', 'notice', 'staffError')),
    CONSTRAINT recipe_giver_permissions_one_act UNIQUE (recipe_ref, act)
);

CREATE INDEX recipe_giver_permissions_recipe_idx ON recipe_giver_permissions (recipe_id);
CREATE INDEX recipe_giver_permissions_family_idx ON recipe_giver_permissions (family_ref);

COMMENT ON TABLE recipe_giver_permissions IS
    'Append-only record of the confirmation that the person a recipe is from agreed, its withdrawal by staff and the removal of that person''s name. UPDATE raises, except the foreign key emptying recipe_id of a recipe that is gone, and the swap of actor_account_id to an erased_ token while an erasure or test reset runs for that account. DELETE and TRUNCATE raise. recipe_ref keeps the recipe id after the delete; family_ref keeps the recipes of one family together.';

-- The top of the walk up the copy links while the owner stays the same.
CREATE FUNCTION recipe_giver_family_top(p_recipe_id uuid) RETURNS uuid AS $$
    WITH RECURSIVE up(id, owner_id, parent) AS (
        SELECT id, owner_id, cloned_from_id FROM recipes WHERE id = p_recipe_id
        UNION
        SELECT r.id, r.owner_id, r.cloned_from_id FROM recipes r JOIN up ON r.id = up.parent AND r.owner_id = up.owner_id
    )
    SELECT u.id FROM up u WHERE NOT EXISTS (SELECT 1 FROM up p WHERE p.id = u.parent) LIMIT 1;
$$ LANGUAGE sql STABLE PARALLEL SAFE SET search_path = pg_catalog, public, pg_temp;

-- Every recipe of the owner below that top (deleted ones too), plus the owner's recipes whose acts carry the family of an
-- act in that walk.
CREATE FUNCTION recipe_giver_family(p_recipe_id uuid) RETURNS SETOF uuid AS $$
    WITH RECURSIVE down(id, owner_id) AS (
        SELECT id, owner_id FROM recipes WHERE id = recipe_giver_family_top(p_recipe_id)
        UNION
        SELECT r.id, r.owner_id FROM recipes r JOIN down d ON r.cloned_from_id = d.id AND r.owner_id = d.owner_id
    )
    SELECT id FROM down
    UNION
    SELECT r.id
      FROM down d
      JOIN recipe_giver_permissions mine ON mine.recipe_ref = d.id
      JOIN recipe_giver_permissions theirs ON theirs.family_ref = mine.family_ref
      JOIN recipes r ON r.id = theirs.recipe_id AND r.owner_id = d.owner_id;
$$ LANGUAGE sql STABLE PARALLEL SAFE SET search_path = pg_catalog, public, pg_temp;

-- NULL, or the first reason why this account cannot take a grant on this recipe.
CREATE FUNCTION recipe_giver_grant_refusal(p_recipe_id uuid, p_account_id text) RETURNS text AS $$
    SELECT CASE
        WHEN NOT EXISTS (SELECT 1 FROM recipes r WHERE r.id = p_recipe_id AND r.origin = 'person') THEN 'NOT_FROM_PERSON'
        WHEN NOT EXISTS (SELECT 1 FROM recipes WHERE id = p_recipe_id AND owner_id = p_account_id)
            OR NOT EXISTS (SELECT 1 FROM recipe_statement_attestations a
                            WHERE a.recipe_ref = p_recipe_id AND a.choice = 'fromPerson' AND a.account_id = p_account_id)
            OR EXISTS (SELECT 1 FROM recipe_statement_attestations a
                        WHERE a.recipe_ref = p_recipe_id AND a.choice = 'fromPerson' AND a.account_id <> p_account_id)
            THEN 'NOT_STATED_BY_OWNER'
        WHEN EXISTS (SELECT 1 FROM recipe_giver_family(p_recipe_id) AS f(id)
                       JOIN recipe_giver_permissions p ON p.recipe_ref = f.id AND p.act = 'revoked') THEN 'REVOKED'
    END;
$$ LANGUAGE sql STABLE PARALLEL SAFE SET search_path = pg_catalog, public, pg_temp;

CREATE FUNCTION recipe_giver_permission_open(p_recipe_id uuid) RETURNS boolean AS $$
    SELECT EXISTS (SELECT 1 FROM recipe_giver_permissions WHERE recipe_ref = p_recipe_id AND act = 'granted')
       AND NOT EXISTS (SELECT 1 FROM recipe_giver_permissions WHERE recipe_ref = p_recipe_id AND act = 'revoked');
$$ LANGUAGE sql STABLE PARALLEL SAFE SET search_path = pg_catalog, public, pg_temp;

-- The plain fact first, so any other recipe pays for one probe only.
CREATE FUNCTION recipe_from_person_unpermitted(p_recipe_id uuid) RETURNS boolean AS $$
    SELECT recipe_is_from_person(p_recipe_id)
       AND NOT (EXISTS (SELECT 1 FROM recipes r WHERE r.id = p_recipe_id AND r.origin = 'person')
                AND recipe_giver_permission_open(p_recipe_id));
$$ LANGUAGE sql STABLE PARALLEL SAFE SET search_path = pg_catalog, public, pg_temp;

-- CREATE OR REPLACE resets unstated attributes, so every attribute is restated.
CREATE OR REPLACE FUNCTION recipe_held_from_readers(r recipes, private_only_keys jsonb) RETURNS boolean AS $$
    SELECT coalesce(r.source_correction_hold, false)
        OR recipe_has_cook_source_evidence(r.id)
        OR coalesce(
               (r.source_type || ':' || coalesce(r.source_kind, '')) IN (SELECT jsonb_array_elements_text(private_only_keys)),
               false)
        OR recipe_from_person_unpermitted(r.id)
        OR coalesce(r.wording_hold, false);
$$ LANGUAGE sql STABLE PARALLEL SAFE SET search_path = pg_catalog, public, pg_temp;

-- Stamps the family and the instant, and decides whether the act may be written. Volatile, so that after a lock wait each
-- statement reads what committed meanwhile.
CREATE FUNCTION recipe_giver_permissions_stamp() RETURNS trigger AS $$
DECLARE
    refused text;
BEGIN
    -- The recipe first, as the hold clears do (0100): an act waits for an erasure that holds the row, and then sees it.
    -- A caller that writes acts on two recipes of one family holds the cook's private-slot lock; this does not order them.
    PERFORM 1 FROM recipes WHERE id = NEW.recipe_id FOR UPDATE;

    IF EXISTS (SELECT 1 FROM account_erasure_jobs
                WHERE owner_id = NEW.actor_account_id AND status IN ('queued', 'running'))
       OR EXISTS (SELECT 1 FROM test_reset_jobs
                   WHERE user_id = NEW.actor_account_id AND status IN ('queued', 'running'))
       OR EXISTS (SELECT 1 FROM author_handles WHERE user_id = NEW.actor_account_id AND erased_at IS NOT NULL) THEN
        RAISE EXCEPTION 'recipe_giver_permissions: the account is being erased' USING ERRCODE = 'check_violation';
    END IF;

    IF NEW.recipe_id IS NULL THEN
        RAISE EXCEPTION 'recipe_giver_permissions: an act names its recipe' USING ERRCODE = 'check_violation';
    END IF;

    NEW.recorded_at := now();

    IF NEW.act = 'granted' THEN
        refused := recipe_giver_grant_refusal(NEW.recipe_id, NEW.actor_account_id);

        IF refused IS NOT NULL THEN
            RAISE EXCEPTION 'recipe_giver_permissions: %', refused USING ERRCODE = 'check_violation';
        END IF;

        NEW.family_ref := recipe_giver_family_top(NEW.recipe_id);
    ELSE
        SELECT family_ref INTO NEW.family_ref FROM recipe_giver_permissions
         WHERE recipe_ref = NEW.recipe_ref AND act = 'granted';

        IF NOT FOUND THEN
            RAISE EXCEPTION 'recipe_giver_permissions: the recipe has no grant' USING ERRCODE = 'check_violation';
        END IF;
    END IF;

    RETURN NEW;
END;
$$ LANGUAGE plpgsql SET search_path = pg_catalog, public, pg_temp;

CREATE TRIGGER trg_recipe_giver_permissions_stamp
    BEFORE INSERT ON recipe_giver_permissions
    FOR EACH ROW EXECUTE FUNCTION recipe_giver_permissions_stamp();

CREATE FUNCTION recipe_giver_permissions_append_only() RETURNS trigger AS $$
BEGIN
    -- The foreign key's own action: the recipe is gone, and only `recipe_id` moves.
    IF TG_OP = 'UPDATE'
       AND OLD.recipe_id IS NOT NULL
       AND NEW.recipe_id IS NULL
       AND NOT EXISTS (SELECT 1 FROM recipes WHERE id = OLD.recipe_id)
       AND to_jsonb(NEW) - 'recipe_id' = to_jsonb(OLD) - 'recipe_id' THEN
        RETURN NEW;
    END IF;

    -- The actor swap: that column alone, from a real id to an erased token, while the actor's erasure or reset runs.
    IF TG_OP = 'UPDATE'
       AND OLD.actor_account_id !~ '^erased_'
       AND NEW.actor_account_id ~ '^erased_[0-9a-f]{32}$'
       AND to_jsonb(NEW) - 'actor_account_id' = to_jsonb(OLD) - 'actor_account_id'
       AND (
           EXISTS (
               SELECT 1 FROM account_erasure_jobs j
                WHERE j.owner_id = OLD.actor_account_id AND j.status IN ('queued', 'running')
           )
           OR (
               EXISTS (SELECT 1 FROM test_principals p WHERE p.user_id = OLD.actor_account_id)
               AND EXISTS (
                   SELECT 1 FROM test_reset_jobs j
                    WHERE j.user_id = OLD.actor_account_id AND j.status = 'running'
               )
           )
       ) THEN
        RETURN NEW;
    END IF;

    RAISE EXCEPTION 'recipe_giver_permissions is append-only' USING ERRCODE = 'check_violation';
END;
$$ LANGUAGE plpgsql SET search_path = pg_catalog, public, pg_temp;

CREATE TRIGGER trg_recipe_giver_permissions_append_only
    BEFORE UPDATE OR DELETE ON recipe_giver_permissions
    FOR EACH ROW EXECUTE FUNCTION recipe_giver_permissions_append_only();

-- `TRUNCATE` fires no row trigger, and `TRUNCATE recipes CASCADE` reaches this table: a statement trigger refuses it.
CREATE FUNCTION recipe_giver_permissions_no_truncate() RETURNS trigger AS $$
BEGIN
    RAISE EXCEPTION 'recipe_giver_permissions is append-only' USING ERRCODE = 'check_violation';
END;
$$ LANGUAGE plpgsql SET search_path = pg_catalog, public, pg_temp;

CREATE TRIGGER trg_recipe_giver_permissions_no_truncate
    BEFORE TRUNCATE ON recipe_giver_permissions
    FOR EACH STATEMENT EXECUTE FUNCTION recipe_giver_permissions_no_truncate();

ALTER TABLE recipes ADD COLUMN giver_name text;
ALTER TABLE recipes
    ADD CONSTRAINT recipes_giver_name_shape
        CHECK (giver_name = btrim(giver_name) AND char_length(giver_name) BETWEEN 1 AND 100) NOT VALID;

COMMENT ON COLUMN recipes.giver_name IS
    'The name of the person the recipe is from, shown while an open grant names them (ADR-0109).';

-- At COMMIT a recipe with a name must have origin person, an open grant that names the giver, and no withdrawn name. It reads
-- the row as it is then. Both tables fire it: a withdrawal that forgets the name writes no recipe row. Not `UPDATE OF origin`:
-- a BEFORE trigger changes that column.
CREATE FUNCTION recipe_giver_name_consented() RETURNS trigger AS $$
DECLARE
    target uuid;
BEGIN
    IF TG_TABLE_NAME = 'recipes' THEN
        target := NEW.id;
    ELSE
        target := NEW.recipe_id;
    END IF;

    IF EXISTS (
        SELECT 1 FROM recipes r
         WHERE r.id = target
           AND r.giver_name IS NOT NULL
           AND NOT (
               r.origin = 'person'
               AND recipe_giver_permission_open(r.id)
               AND EXISTS (SELECT 1 FROM recipe_giver_permissions p
                            WHERE p.recipe_ref = r.id AND p.act = 'granted' AND p.names_giver)
               AND NOT EXISTS (SELECT 1 FROM recipe_giver_permissions p
                                WHERE p.recipe_ref = r.id AND p.act = 'namingWithdrawn'))
    ) THEN
        RAISE EXCEPTION 'recipes.giver_name needs an open grant that names the giver' USING ERRCODE = 'check_violation';
    END IF;

    RETURN NULL;
END;
$$ LANGUAGE plpgsql SET search_path = pg_catalog, public, pg_temp;

CREATE CONSTRAINT TRIGGER recipes_giver_name_consented
    AFTER INSERT OR UPDATE ON recipes
    DEFERRABLE INITIALLY DEFERRED
    FOR EACH ROW WHEN (NEW.giver_name IS NOT NULL)
    EXECUTE FUNCTION recipe_giver_name_consented();

CREATE CONSTRAINT TRIGGER recipe_giver_permissions_name_consented
    AFTER INSERT ON recipe_giver_permissions
    DEFERRABLE INITIALLY DEFERRED
    FOR EACH ROW EXECUTE FUNCTION recipe_giver_name_consented();

-- The fact is copied with the copy. Her own copy keeps the statement and now gets its row too. A row of another account than
-- the copy's owner is taken first, so a copy never counts as stated by an owner who did not state it.
CREATE OR REPLACE FUNCTION recipes_clone_inherits_from_person() RETURNS trigger AS $$
BEGIN
    IF NEW.origin IN ('unstated', 'publicDomain', 'commiseWritten', 'person')
       AND recipe_is_from_person(NEW.cloned_from_id) THEN
        INSERT INTO recipe_statement_attestations (recipe_id, recipe_ref, account_id, mode, choice, wording_version, locale,
            action, recorded_at)
        SELECT NEW.id, NEW.id, a.account_id, a.mode, a.choice, a.wording_version, a.locale, a.action, a.recorded_at
          FROM recipe_statement_attestations a
         WHERE a.recipe_ref = NEW.cloned_from_id AND a.choice = 'fromPerson'
         ORDER BY (a.account_id = NEW.owner_id), a.recorded_at DESC, a.id DESC
         LIMIT 1;
    END IF;

    RETURN NULL;
END;
$$ LANGUAGE plpgsql SET search_path = pg_catalog, public, pg_temp;
