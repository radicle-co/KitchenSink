-- 0103 — a recipe stores its origin in one column: the EXPAND change (ADR-0104 Decision 2).
--
-- `recipes.origin` is added beside the old `(source_type, source_kind, statement_kind)` triple. ONE pair of SQL functions maps
-- between the two, fail-closed (a CASE with no ELSE raises `case_not_found`, SQLSTATE 20000), and a trigger keeps the four
-- columns in step for one release, so a previous-release writer that knows only the triple keeps working. The contract change
-- (its own migration, one release later) drops the triple.
--
-- What does NOT move: `recipe_held_from_readers` (the read rule) and the erasure predicate stay on the triple and its key
-- format, because recipe-workers binds the keys from its own stack. `commise_written` enters the database CHECK only: nothing
-- writes it in this release, and nothing can read it (003B ships its read mapping one release before its first writer).
--
-- Deploy safety: everything runs in one transaction. A row the mapping cannot name (a correction row outside the table below)
-- aborts the migration and applies nothing.

SET LOCAL lock_timeout = '5s';

-- ── 1. The refusal CHECK, validated first ─────────────────────────────────────────────────────────────────────────────────────
-- A book or paid-site recipe with no source kind is a legacy shape the product never produces. Validating here, in every stage,
-- fails one statement closed when such a row exists, so the function rewrites below are exact (the mapping on `recipes` is then
-- one-to-one). It is deliberately NOT `NOT VALID`.
ALTER TABLE recipes
    ADD CONSTRAINT recipes_imported_states_its_source
    CHECK (source_type NOT IN ('imported_physical', 'imported_paid') OR source_kind IS NOT NULL);

-- ── 2. The label CHECK admits the new storage value ───────────────────────────────────────────────────────────────────────────
ALTER TABLE recipes DROP CONSTRAINT recipes_source_type_check;
ALTER TABLE recipes
    ADD CONSTRAINT recipes_source_type_check
    CHECK (source_type IN ('user_created', 'imported_public', 'imported_physical', 'imported_paid', 'commise_written'));

-- ── 3. The mapping, in both directions, written once ──────────────────────────────────────────────────────────────────────────
-- The two legacy arms (`imported_physical` or `imported_paid` with no kind) are mapped so a legacy correction row backfills; no
-- recipe row can hold one after step 1. A triple outside this table raises `case_not_found`: this is a CASE STATEMENT, because
-- a CASE expression with no ELSE returns NULL instead of raising.
CREATE FUNCTION recipe_origin_of(p_source_type text, p_source_kind text, p_statement_kind text) RETURNS text AS $$
BEGIN
    CASE
        WHEN p_source_type = 'user_created' AND p_source_kind IS NULL AND p_statement_kind IS NULL THEN RETURN 'unstated';
        WHEN p_source_type = 'user_created' AND p_source_kind IS NULL AND p_statement_kind = 'authored' THEN RETURN 'own';
        WHEN p_source_type = 'user_created' AND p_source_kind IS NULL AND p_statement_kind = 'fromPerson' THEN RETURN 'person';
        WHEN p_source_type = 'imported_public' AND p_source_kind IS NULL AND p_statement_kind IS NULL THEN RETURN 'publicDomain';
        WHEN p_source_type = 'imported_public' AND p_source_kind = 'public_web' AND p_statement_kind = 'source' THEN RETURN 'webPage';
        WHEN p_source_type = 'imported_physical' AND p_source_kind = 'book' AND p_statement_kind = 'source' THEN RETURN 'book';
        WHEN p_source_type = 'imported_physical' AND p_source_kind IS NULL AND p_statement_kind IS NULL THEN RETURN 'book';
        WHEN p_source_type = 'imported_paid' AND p_source_kind = 'paid_site' AND p_statement_kind = 'source' THEN RETURN 'paidSite';
        WHEN p_source_type = 'imported_paid' AND p_source_kind IS NULL AND p_statement_kind IS NULL THEN RETURN 'paidSite';
        WHEN p_source_type = 'commise_written' AND p_source_kind IS NULL AND p_statement_kind IS NULL THEN RETURN 'commiseWritten';
    END CASE;
END;
$$ LANGUAGE plpgsql IMMUTABLE PARALLEL SAFE SET search_path = pg_catalog, public, pg_temp;

-- The inverse. A plpgsql CASE statement with no ELSE raises `case_not_found` for an origin it does not name.
CREATE FUNCTION recipe_origin_triple(
    p_origin text, OUT source_type text, OUT source_kind text, OUT statement_kind text
) AS $$
BEGIN
    CASE p_origin
        WHEN 'unstated' THEN source_type := 'user_created'; source_kind := NULL; statement_kind := NULL;
        WHEN 'own' THEN source_type := 'user_created'; source_kind := NULL; statement_kind := 'authored';
        WHEN 'person' THEN source_type := 'user_created'; source_kind := NULL; statement_kind := 'fromPerson';
        WHEN 'publicDomain' THEN source_type := 'imported_public'; source_kind := NULL; statement_kind := NULL;
        WHEN 'webPage' THEN source_type := 'imported_public'; source_kind := 'public_web'; statement_kind := 'source';
        WHEN 'book' THEN source_type := 'imported_physical'; source_kind := 'book'; statement_kind := 'source';
        WHEN 'paidSite' THEN source_type := 'imported_paid'; source_kind := 'paid_site'; statement_kind := 'source';
        WHEN 'commiseWritten' THEN source_type := 'commise_written'; source_kind := NULL; statement_kind := NULL;
    END CASE;
END;
$$ LANGUAGE plpgsql IMMUTABLE PARALLEL SAFE SET search_path = pg_catalog, public, pg_temp;

-- ── 4. The column, backfilled ─────────────────────────────────────────────────────────────────────────────────────────────────
ALTER TABLE recipes
    ADD COLUMN origin text NOT NULL DEFAULT 'unstated',
    ADD CONSTRAINT recipes_origin_check CHECK (origin IN
        ('unstated', 'own', 'webPage', 'book', 'paidSite', 'person', 'publicDomain', 'commiseWritten'));

-- Only the no-op source-confirmed ratchet fires here: the sync trigger below does not exist yet.
-- The column starts at its default ('unstated'), so the WHERE selects every row whose origin is not already the one its triple
-- maps to: all but the unstated rows, which it leaves alone.
UPDATE recipes SET origin = recipe_origin_of(source_type, source_kind, statement_kind)
 WHERE origin IS DISTINCT FROM recipe_origin_of(source_type, source_kind, statement_kind);

-- ── 5. The two sides stay in step for one release ─────────────────────────────────────────────────────────────────────────────
-- A BEFORE trigger cannot see the SET list, so it compares values (NEW with OLD on UPDATE, NEW with the column defaults on
-- INSERT) and derives only the side that did not move. When both moved, nothing is derived and `recipes_origin_matches_triple`
-- refuses a disagreement: a silent overwrite would hide a writer bug. The name sorts before every `trg_recipes_*`, so it runs
-- first.
CREATE FUNCTION recipes_origin_sync() RETURNS trigger AS $$
DECLARE
    v_origin_moved boolean;
    v_triple_moved boolean;
BEGIN
    IF TG_OP = 'INSERT' THEN
        v_origin_moved := NEW.origin IS DISTINCT FROM 'unstated';
        v_triple_moved := (NEW.source_type, NEW.source_kind, NEW.statement_kind)
            IS DISTINCT FROM ('user_created'::text, NULL::text, NULL::text);
    ELSE
        v_origin_moved := NEW.origin IS DISTINCT FROM OLD.origin;
        v_triple_moved := (NEW.source_type, NEW.source_kind, NEW.statement_kind)
            IS DISTINCT FROM (OLD.source_type, OLD.source_kind, OLD.statement_kind);
    END IF;

    IF v_origin_moved AND NOT v_triple_moved THEN
        SELECT t.source_type, t.source_kind, t.statement_kind
          INTO NEW.source_type, NEW.source_kind, NEW.statement_kind
          FROM recipe_origin_triple(NEW.origin) t;
    ELSIF v_triple_moved AND NOT v_origin_moved THEN
        NEW.origin := recipe_origin_of(NEW.source_type, NEW.source_kind, NEW.statement_kind);
    END IF;

    RETURN NEW;
END;
$$ LANGUAGE plpgsql SET search_path = pg_catalog, public, pg_temp;

CREATE TRIGGER recipes_origin_sync
    BEFORE INSERT OR UPDATE ON recipes
    FOR EACH ROW EXECUTE FUNCTION recipes_origin_sync();

ALTER TABLE recipes
    ADD CONSTRAINT recipes_origin_matches_triple
    CHECK (origin = recipe_origin_of(source_type, source_kind, statement_kind));

-- ── 6. The functions that read the triple move to `origin` ────────────────────────────────────────────────────────────────────
-- `statement_kind IS NULL` is exactly "origin is unstated, publicDomain or commiseWritten" once step 1 holds. The same three
-- values everywhere, never `= 'unstated'` alone: a public-domain or Commise-written recipe can carry a "from a person"
-- attestation too.
CREATE OR REPLACE FUNCTION recipe_needs_statement(p_recipe_id uuid) RETURNS boolean AS $$
    SELECT EXISTS (
        SELECT 1 FROM recipes r
         WHERE r.id = p_recipe_id
           AND r.origin = 'unstated'
           AND (r.content_pasted_at IS NOT NULL
                OR EXISTS (SELECT 1 FROM recipe_source_evidence e WHERE e.recipe_id = r.id))
    );
$$ LANGUAGE sql STABLE SET search_path = pg_catalog, public, pg_temp;

CREATE OR REPLACE FUNCTION recipe_is_from_person(p_recipe_id uuid) RETURNS boolean AS $$
    SELECT EXISTS (
        SELECT 1 FROM recipes r
         WHERE r.id = p_recipe_id
           AND (r.origin = 'person'
                OR (r.origin IN ('unstated', 'publicDomain', 'commiseWritten')
                    AND EXISTS (SELECT 1 FROM recipe_statement_attestations a
                                 WHERE a.recipe_id = r.id AND a.choice = 'fromPerson')))
    );
$$ LANGUAGE sql STABLE PARALLEL SAFE SET search_path = pg_catalog, public, pg_temp;

CREATE OR REPLACE FUNCTION recipes_clone_inherits_from_person() RETURNS trigger AS $$
BEGIN
    IF NEW.origin IN ('unstated', 'publicDomain', 'commiseWritten') AND recipe_is_from_person(NEW.cloned_from_id) THEN
        INSERT INTO recipe_statement_attestations (recipe_id, recipe_ref, account_id, mode, choice, wording_version, locale,
            action, recorded_at)
        SELECT NEW.id, NEW.id, a.account_id, a.mode, a.choice, a.wording_version, a.locale, a.action, a.recorded_at
          FROM recipe_statement_attestations a
         WHERE a.recipe_ref = NEW.cloned_from_id AND a.choice = 'fromPerson'
         ORDER BY a.recorded_at DESC, a.id DESC
         LIMIT 1;
    END IF;

    RETURN NULL;
END;
$$ LANGUAGE plpgsql SET search_path = pg_catalog, public, pg_temp;

-- The evidence table keeps its own `source_kind` column; only the recipe side reads `origin`.
CREATE OR REPLACE FUNCTION recipes_stated_source_has_evidence() RETURNS trigger AS $$
DECLARE
    v_kind text := (recipe_origin_triple(NEW.origin)).source_kind;
BEGIN
    IF NOT EXISTS (
        SELECT 1 FROM recipe_source_evidence e
         WHERE e.recipe_id = NEW.id
           AND e.source_kind = v_kind
           AND e.source_url IS NOT DISTINCT FROM NEW.source_url
    ) THEN
        RAISE EXCEPTION 'recipe % states a source (%) with no recipe_source_evidence row', NEW.id, v_kind
            USING ERRCODE = 'check_violation';
    END IF;

    RETURN NULL;
END;
$$ LANGUAGE plpgsql SET search_path = pg_catalog, public, pg_temp;

-- It names both columns: a previous-release write never names `origin`, and a new-release write never names `source_kind`.
DROP TRIGGER recipes_stated_source_has_evidence ON recipes;
CREATE CONSTRAINT TRIGGER recipes_stated_source_has_evidence
    AFTER INSERT OR UPDATE OF source_kind, origin, source_url ON recipes
    DEFERRABLE INITIALLY DEFERRED
    FOR EACH ROW WHEN (NEW.origin IN ('webPage', 'book', 'paidSite'))
    EXECUTE FUNCTION recipes_stated_source_has_evidence();

-- ── 7. Pairing rules restated on `origin` ─────────────────────────────────────────────────────────────────────────────────────
-- The value list, the kind-to-label pairing and the "carries no source" rules cannot break inside one column. A web page keeps
-- its link.
ALTER TABLE recipes
    ADD CONSTRAINT recipes_origin_web_page_has_link CHECK (origin <> 'webPage' OR source_url IS NOT NULL);

-- ── 8. The correction table ───────────────────────────────────────────────────────────────────────────────────────────────────
ALTER TABLE recipe_source_corrections
    ADD COLUMN old_origin text,
    ADD COLUMN new_origin text,
    ADD CONSTRAINT recipe_source_corrections_old_origin_check CHECK (old_origin IN
        ('unstated', 'own', 'webPage', 'book', 'paidSite', 'person', 'publicDomain', 'commiseWritten')),
    ADD CONSTRAINT recipe_source_corrections_new_origin_check CHECK (new_origin IN
        ('unstated', 'own', 'webPage', 'book', 'paidSite', 'person', 'publicDomain', 'commiseWritten'));

-- The guard refuses every UPDATE, this one included, so it is off for the backfill alone (0090's precedent).
ALTER TABLE recipe_source_corrections DISABLE TRIGGER trg_recipe_source_corrections_append_only;
UPDATE recipe_source_corrections
   SET old_origin = recipe_origin_of(old_source_type, old_source_kind, old_statement_kind),
       new_origin = recipe_origin_of(new_source_type, new_source_kind, new_statement_kind)
 WHERE old_origin IS NULL OR new_origin IS NULL;
ALTER TABLE recipe_source_corrections ENABLE TRIGGER trg_recipe_source_corrections_append_only;

-- A previous-release insert names the triple only: each side is filled from it.
CREATE FUNCTION recipe_source_corrections_origin_fill() RETURNS trigger AS $$
BEGIN
    NEW.old_origin := COALESCE(NEW.old_origin,
        recipe_origin_of(NEW.old_source_type, NEW.old_source_kind, NEW.old_statement_kind));
    NEW.new_origin := COALESCE(NEW.new_origin,
        recipe_origin_of(NEW.new_source_type, NEW.new_source_kind, NEW.new_statement_kind));

    RETURN NEW;
END;
$$ LANGUAGE plpgsql SET search_path = pg_catalog, public, pg_temp;

CREATE TRIGGER trg_recipe_source_corrections_origin_fill
    BEFORE INSERT ON recipe_source_corrections
    FOR EACH ROW EXECUTE FUNCTION recipe_source_corrections_origin_fill();

-- Non-null by CHECK now, NOT NULL at the contract change. `IS NOT NULL` keeps a nullable column from failing open.
ALTER TABLE recipe_source_corrections
    ADD CONSTRAINT recipe_source_corrections_old_origin_matches
        CHECK (old_origin IS NOT NULL AND old_origin = recipe_origin_of(old_source_type, old_source_kind, old_statement_kind)),
    ADD CONSTRAINT recipe_source_corrections_new_origin_matches
        CHECK (new_origin IS NOT NULL AND new_origin = recipe_origin_of(new_source_type, new_source_kind, new_statement_kind));

CREATE OR REPLACE FUNCTION recipe_source_corrections_append_only() RETURNS trigger AS $$
BEGIN
    IF TG_OP = 'DELETE' AND NOT EXISTS (SELECT 1 FROM recipes WHERE id = OLD.recipe_id) THEN
        RETURN OLD; -- the recipe is gone: only its ON DELETE CASCADE reaches here
    END IF;

    -- The erasure relabel: the actor alone, from a real id to an erased token, while the actor's erasure is in flight (or the
    -- actor is a registered test principal whose reset is running), as 0090 allows for the attestations. Every other column
    -- must be unchanged.
    IF TG_OP = 'UPDATE'
       AND OLD.actor_account_id !~ '^erased_'
       AND NEW.actor_account_id ~ '^erased_[0-9a-f]{32}$'
       AND NEW.id IS NOT DISTINCT FROM OLD.id
       AND NEW.recipe_id IS NOT DISTINCT FROM OLD.recipe_id
       AND NEW.recorded_at IS NOT DISTINCT FROM OLD.recorded_at
       AND NEW.old_source_type IS NOT DISTINCT FROM OLD.old_source_type
       AND NEW.new_source_type IS NOT DISTINCT FROM OLD.new_source_type
       AND NEW.old_source_kind IS NOT DISTINCT FROM OLD.old_source_kind
       AND NEW.new_source_kind IS NOT DISTINCT FROM OLD.new_source_kind
       AND NEW.old_statement_kind IS NOT DISTINCT FROM OLD.old_statement_kind
       AND NEW.new_statement_kind IS NOT DISTINCT FROM OLD.new_statement_kind
       AND NEW.old_origin IS NOT DISTINCT FROM OLD.old_origin
       AND NEW.new_origin IS NOT DISTINCT FROM OLD.new_origin
       AND NEW.old_source_url IS NOT DISTINCT FROM OLD.old_source_url
       AND NEW.new_source_url IS NOT DISTINCT FROM OLD.new_source_url
       AND NEW.old_source_attribution IS NOT DISTINCT FROM OLD.old_source_attribution
       AND NEW.new_source_attribution IS NOT DISTINCT FROM OLD.new_source_attribution
       AND NEW.ground IS NOT DISTINCT FROM OLD.ground
       AND NEW.reason IS NOT DISTINCT FROM OLD.reason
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

    RAISE EXCEPTION 'recipe_source_corrections is append-only' USING ERRCODE = 'check_violation';
END;
$$ LANGUAGE plpgsql SET search_path = pg_catalog, public, pg_temp;

-- ── 9. Comments ───────────────────────────────────────────────────────────────────────────────────────────────────────────────
COMMENT ON COLUMN recipes.origin IS
    'The recipe''s origin in one column (ADR-0104). Kept in step with source_type, source_kind and statement_kind by recipes_origin_sync until the contract change drops the triple. commiseWritten has no read mapping in this release.';
COMMENT ON COLUMN recipe_source_corrections.old_origin IS
    'recipe_origin_of(old_source_type, old_source_kind, old_statement_kind): filled by trigger, held by CHECK, NOT NULL at the contract change.';
COMMENT ON COLUMN recipe_source_corrections.new_origin IS
    'recipe_origin_of(new_source_type, new_source_kind, new_statement_kind): filled by trigger, held by CHECK, NOT NULL at the contract change.';
COMMENT ON FUNCTION recipe_origin_of(text, text, text) IS
    'The ONE mapping from the old triple to recipes.origin. A triple outside the table raises case_not_found (SQLSTATE 20000): every caller fails closed.';
COMMENT ON FUNCTION recipe_origin_triple(text) IS
    'The inverse of recipe_origin_of for the producible origins. An unknown origin raises case_not_found (SQLSTATE 20000).';
