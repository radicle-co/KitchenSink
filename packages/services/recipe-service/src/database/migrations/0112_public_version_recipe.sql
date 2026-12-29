-- 0112 — the recipe's facts for a public version, and the read rule's fifth term (T029, T410).
--
-- A public version names its source record and holds its page. A cook's copy of one names the record only. The wording
-- hold hides a public version from every reader but its owner.
--
-- Expand-only (ADR-0035): new columns with constant defaults, so no row is rewritten. Each CHECK and foreign key is
-- added NOT VALID, binds every new write at once, and is validated by the next file.
--
-- The page index is built in this transaction, so it reads the table once under the lock.
SET LOCAL lock_timeout = '5s';

ALTER TABLE recipes
    ADD COLUMN source_record_id uuid,
    ADD COLUMN source_page_key text,
    ADD COLUMN public_credit text,
    ADD COLUMN engine_version text,
    ADD COLUMN public_attempts smallint NOT NULL DEFAULT 0,
    ADD COLUMN wording_hold boolean NOT NULL DEFAULT false;

ALTER TABLE recipes
    -- A cook's copy has a record and no page key, so the record has a key of its own beside the pair.
    ADD CONSTRAINT recipes_source_record_id_fkey FOREIGN KEY (source_record_id)
        REFERENCES recipe_source_records (id) NOT VALID,
    -- A page key is its record's. The pair is not checked while the page key is NULL.
    ADD CONSTRAINT recipes_source_record_page_fkey FOREIGN KEY (source_record_id, source_page_key)
        REFERENCES recipe_source_records (id, page_key) NOT VALID,
    ADD CONSTRAINT recipes_public_version_has_record
        CHECK (origin <> 'commiseWritten' OR source_record_id IS NOT NULL) NOT VALID,
    ADD CONSTRAINT recipes_public_version_has_page_key
        CHECK (origin <> 'commiseWritten' OR source_page_key IS NOT NULL) NOT VALID,
    ADD CONSTRAINT recipes_page_key_only_public_version
        CHECK (source_page_key IS NULL OR origin = 'commiseWritten') NOT VALID,
    ADD CONSTRAINT recipes_record_origins
        CHECK (source_record_id IS NULL OR origin IN ('commiseWritten', 'unstated')) NOT VALID,
    ADD CONSTRAINT recipes_commise_written_not_clone
        CHECK (origin <> 'commiseWritten' OR cloned_from_id IS NULL) NOT VALID,
    ADD CONSTRAINT recipes_wording_hold_public_version
        CHECK (NOT wording_hold OR origin = 'commiseWritten') NOT VALID,
    ADD CONSTRAINT recipes_engine_version_public_version
        CHECK (engine_version IS NULL OR origin = 'commiseWritten') NOT VALID,
    ADD CONSTRAINT recipes_public_credit_value CHECK (public_credit IN ('free', 'paid')) NOT VALID,
    ADD CONSTRAINT recipes_public_credit_iff_record
        CHECK ((public_credit IS NOT NULL) = (source_record_id IS NOT NULL)) NOT VALID,
    ADD CONSTRAINT recipes_public_attempts_check CHECK (public_attempts BETWEEN 0 AND 3) NOT VALID;

-- One public version for each page. A delete in the app keeps the row, and frees the page.
CREATE UNIQUE INDEX recipes_public_version_page_key_idx ON recipes (source_page_key)
    WHERE source_page_key IS NOT NULL AND deleted_at IS NULL;

-- The fifth term. CREATE OR REPLACE resets unstated attributes, so every attribute is restated.
CREATE OR REPLACE FUNCTION recipe_held_from_readers(r recipes, private_only_keys jsonb) RETURNS boolean AS $$
    SELECT coalesce(r.source_correction_hold, false)
        OR recipe_has_cook_source_evidence(r.id)
        OR coalesce(
               (r.source_type || ':' || coalesce(r.source_kind, '')) IN (SELECT jsonb_array_elements_text(private_only_keys)),
               false)
        OR recipe_is_from_person(r.id)
        OR coalesce(r.wording_hold, false);
$$ LANGUAGE sql STABLE PARALLEL SAFE SET search_path = pg_catalog, public, pg_temp;
