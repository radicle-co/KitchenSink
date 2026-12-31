-- 0119 — the three lists that classify a page a recipe came from: the paid sites, the US federal publishers and the
-- licences we honour (003B, T084). The migration writes no name: the lists are empty until a later migration adds one.
--
-- The service reads the lists and cannot change them. A REVOKE would not hold, because the migration runner grants the
-- service role its table rights again after every run, so a statement trigger refuses every writer that is not a member
-- of the table's owner. A later migration can add names. TRUNCATE is not in the service role's rights.
--
-- A website has one stored form: lower case, ASCII, no `www.`, no port, no dot at either end.

SET LOCAL lock_timeout = '5s';

CREATE TABLE recipe_source_lists (
    list text NOT NULL,
    value text NOT NULL,
    CONSTRAINT recipe_source_lists_pkey PRIMARY KEY (list, value),
    CONSTRAINT recipe_source_lists_list_check CHECK (list IN ('paidSite', 'federalPublisher', 'honouredLicence')),
    CONSTRAINT recipe_source_lists_website_check CHECK (
        list NOT IN ('paidSite', 'federalPublisher')
        OR (value ~ '^[a-z0-9]([a-z0-9.-]*[a-z0-9])?$' AND value !~ '^www\.')
    )
);

COMMENT ON TABLE recipe_source_lists IS
    'Lists of websites and licences, changed only by a migration. It holds no cook id, so the account erasure deletes no row here.';

CREATE FUNCTION recipe_source_lists_refuse_write() RETURNS trigger
    LANGUAGE plpgsql
    SET search_path = pg_catalog, public, pg_temp
AS $$
BEGIN
    IF NOT pg_has_role(session_user, (SELECT c.relowner FROM pg_catalog.pg_class c WHERE c.oid = TG_RELID), 'MEMBER') THEN
        RAISE EXCEPTION 'recipe_source_lists is changed only by a migration' USING ERRCODE = 'insufficient_privilege';
    END IF;

    RETURN NULL;
END;
$$;

CREATE TRIGGER trg_recipe_source_lists_migration_only
    BEFORE INSERT OR UPDATE OR DELETE ON recipe_source_lists
    FOR EACH STATEMENT EXECUTE FUNCTION recipe_source_lists_refuse_write();
