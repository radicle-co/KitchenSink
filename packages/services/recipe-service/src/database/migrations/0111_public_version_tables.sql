-- 0111 — the source records and the writing jobs of public versions (T029, T174, T215).
--
-- `recipe_source_records` says what a third-party import read from its page. It only grows. `public_version_jobs` holds
-- the writing of one public version: its state, its holder and, while it can still be written again, its text.
--
-- Expand-only (ADR-0035): two new tables, so each CHECK is inline and there is no validating twin. The closed lists of
-- states, paths and refusals are recipe-core's `public-version/job-expiry`; a parity test holds these CHECKs to them.
--
-- ⚠️ LOCK ORDER. A foreign key takes SHARE ROW EXCLUSIVE on the table it points to, which waits for its writers. The
-- order of the writers at this migration is `recipes`, then `recipe_import_items`: a save writes the recipe first, and
-- the account erasure deletes the recipes first. PostgreSQL adds the keys of a CREATE TABLE in the order in which they
-- stand, so `private_recipe_id` names `recipes` on its column, ahead of the table-level key to the items.
SET LOCAL lock_timeout = '5s';

CREATE TABLE recipe_source_records (
    id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
    evidence_id uuid,
    source_key text NOT NULL,
    source_class text NOT NULL
        CONSTRAINT recipe_source_records_source_class_check CHECK (source_class IN ('site', 'aggregator', 'paid_site')),
    classification text NOT NULL
        CONSTRAINT recipe_source_records_classification_check CHECK (classification IN ('open', 'thirdParty', 'paid')),
    classification_inputs jsonb NOT NULL,
    fingerprint_format smallint NOT NULL,
    fingerprint_key_version smallint NOT NULL,
    step_shingles bigint[] NOT NULL,
    title_shingles bigint[] NOT NULL,
    title_hash bigint NOT NULL,
    page_key text NOT NULL,
    published_on date,
    language text CONSTRAINT recipe_source_records_language_check CHECK (language ~ '^[a-z]{2,3}$'),
    recorded_at timestamptz NOT NULL DEFAULT now(),
    -- The target of the paired keys: a copy of a page key is tied to the record that holds it.
    CONSTRAINT recipe_source_records_id_page_key UNIQUE (id, page_key)
);

CREATE INDEX recipe_source_records_page_key_idx ON recipe_source_records (page_key);
CREATE INDEX recipe_source_records_evidence_id_idx ON recipe_source_records (evidence_id);

COMMENT ON TABLE recipe_source_records IS
    'Append-only. It holds no cook id and no source text, so the account erasure deletes no row here. The one ruled exception is the removal of a cook''s own site address (016-FR-037), which the account-closure worker brings. There is no purge yet: how long a row is kept (003B, C-14) is open and is decided before the first row is written.';

CREATE FUNCTION recipe_source_records_append_only() RETURNS trigger
    LANGUAGE plpgsql
    SET search_path = pg_catalog, public, pg_temp
AS $$
BEGIN
    RAISE EXCEPTION 'recipe_source_records is append-only' USING ERRCODE = 'check_violation';
END;
$$;

CREATE TRIGGER trg_recipe_source_records_append_only
    BEFORE UPDATE OR DELETE ON recipe_source_records
    FOR EACH ROW EXECUTE FUNCTION recipe_source_records_append_only();

-- A TRUNCATE fires no row trigger.
CREATE TRIGGER trg_recipe_source_records_no_truncate
    BEFORE TRUNCATE ON recipe_source_records
    FOR EACH STATEMENT EXECUTE FUNCTION recipe_source_records_append_only();

CREATE TABLE public_version_jobs (
    id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
    source_record_id uuid NOT NULL,
    page_key text NOT NULL,
    user_id varchar(255) NOT NULL,
    import_item_import_id uuid,
    import_item_ordinal integer,
    private_recipe_id uuid
        CONSTRAINT public_version_jobs_private_recipe_fkey REFERENCES recipes (id) ON DELETE SET NULL,
    private_digest text
        CONSTRAINT public_version_jobs_private_digest_check CHECK (private_digest ~ '^[0-9a-f]{64}$'),
    state text NOT NULL
        CONSTRAINT public_version_jobs_state_check CHECK (state IN
            ('pending', 'writing', 'ready', 'checkRefused', 'budgetSpent', 'failed', 'cancelled', 'published')),
    path text NOT NULL CONSTRAINT public_version_jobs_path_check CHECK (path IN ('public', 'both', 'later')),
    refusal text
        CONSTRAINT public_version_jobs_refusal_check
            CHECK (refusal IN ('factMissing', 'factAdded', 'tooSimilar', 'unreadable')),
    public_writer_calls integer NOT NULL DEFAULT 0,
    public_writer_cost_micro_usd bigint NOT NULL DEFAULT 0,
    engine_version text,
    facts_snapshot jsonb,
    source_steps jsonb,
    output jsonb,
    created_at timestamptz NOT NULL DEFAULT now(),
    claimed_at timestamptz,
    state_changed_at timestamptz NOT NULL DEFAULT now(),
    finished_at timestamptz,
    CONSTRAINT public_version_jobs_source_record_fkey
        FOREIGN KEY (source_record_id, page_key) REFERENCES recipe_source_records (id, page_key),
    CONSTRAINT public_version_jobs_import_item_fkey
        FOREIGN KEY (import_item_import_id, import_item_ordinal)
        REFERENCES recipe_import_items (import_id, ordinal) ON DELETE SET NULL,
    CONSTRAINT public_version_jobs_refusal_iff_check_refused
        CHECK ((refusal IS NOT NULL) = (state = 'checkRefused')),
    -- An ended job keeps no source text, and the clean-up finds it by its end time.
    CONSTRAINT public_version_jobs_ended_keeps_no_text
        CHECK (state NOT IN ('published', 'cancelled', 'budgetSpent')
            OR (finished_at IS NOT NULL AND source_steps IS NULL AND facts_snapshot IS NULL AND output IS NULL)),
    -- The clean-up reads the end time alone, so a running job must have none.
    CONSTRAINT public_version_jobs_live_has_no_end
        CHECK (state NOT IN ('pending', 'writing', 'ready') OR finished_at IS NULL),
    CONSTRAINT public_version_jobs_item_pair
        CHECK (num_nonnulls(import_item_import_id, import_item_ordinal) IN (0, 2)),
    CONSTRAINT public_version_jobs_public_no_private_recipe
        CHECK (path <> 'public' OR private_recipe_id IS NULL),
    CONSTRAINT public_version_jobs_later_no_item
        CHECK (path <> 'later' OR import_item_import_id IS NULL)
);

COMMENT ON COLUMN public_version_jobs.facts_snapshot IS 'The facts sheet, built from the steps with text only.';
COMMENT ON COLUMN public_version_jobs.source_steps IS 'The source steps with text only, as the writer reads them.';

CREATE UNIQUE INDEX public_version_jobs_live_page_idx ON public_version_jobs (page_key)
    WHERE state IN ('pending', 'writing', 'ready');
CREATE INDEX public_version_jobs_user_created_idx ON public_version_jobs (user_id, created_at);
CREATE INDEX public_version_jobs_private_recipe_idx ON public_version_jobs (private_recipe_id, created_at DESC);
CREATE INDEX public_version_jobs_item_idx
    ON public_version_jobs (import_item_import_id, import_item_ordinal, created_at DESC);
CREATE INDEX public_version_jobs_finished_idx ON public_version_jobs (finished_at) WHERE finished_at IS NOT NULL;
