-- 0109 — an import item has a channel, `bulk` or `paste`, and counts what its public version has cost (003B-P1a).
--
-- `channel` says how the item arrived and never changes after the insert. A pasted item is the only one of its import, so
-- it stands at place 0, and it may hold a parse job before its unit is spent; a bulk item still may not. `public_attempts`
-- counts the writer's attempts (0 to 3), and the two `public_writer_*` columns hold its AI use.
--
-- Expand-only (ADR-0035): every new column has a default, so the running release's inserts keep working. Each CHECK is
-- added NOT VALID, which binds every new write at once; 0110 scans the existing rows under a lighter lock. The payment
-- rule is dropped and added again under the same name, because a CHECK cannot be altered. No IF EXISTS, on purpose: a
-- database that names it otherwise fails loudly.
--
-- ⚠️ Bounded wait: ALTER TABLE takes ACCESS EXCLUSIVE on the table. A deploy that cannot take it in 5 s fails and a re-run
-- retries it (`migrationLockTimeout.test.ts` holds the rule).
SET LOCAL lock_timeout = '5s';

ALTER TABLE recipe_import_items
    ADD COLUMN channel text NOT NULL DEFAULT 'bulk',
    ADD COLUMN public_attempts smallint NOT NULL DEFAULT 0,
    ADD COLUMN public_writer_calls integer NOT NULL DEFAULT 0,
    ADD COLUMN public_writer_cost_micro_usd bigint NOT NULL DEFAULT 0,
    DROP CONSTRAINT recipe_import_items_job_needs_payment;

ALTER TABLE recipe_import_items
    ADD CONSTRAINT recipe_import_items_channel_check
        CHECK (channel IN ('bulk', 'paste')) NOT VALID,
    ADD CONSTRAINT recipe_import_items_paste_at_zero
        CHECK (channel = 'bulk' OR ordinal = 0) NOT VALID,
    ADD CONSTRAINT recipe_import_items_public_attempts_check
        CHECK (public_attempts BETWEEN 0 AND 3) NOT VALID,
    ADD CONSTRAINT recipe_import_items_job_needs_payment
        CHECK (parse_job_id IS NULL OR allowance_spent_at IS NOT NULL OR channel = 'paste') NOT VALID;

-- A trigger, because a CHECK cannot see the old row. It compares the values, not the SET list, so an update that writes
-- the channel an item already has passes.
CREATE FUNCTION recipe_import_items_channel_fixed() RETURNS trigger
    LANGUAGE plpgsql
    SET search_path = pg_catalog, public, pg_temp
AS $$
BEGIN
    RAISE EXCEPTION 'recipe_import_items.channel never changes' USING ERRCODE = 'check_violation';
END;
$$;

CREATE TRIGGER trg_recipe_import_items_channel_fixed
    BEFORE UPDATE ON recipe_import_items
    FOR EACH ROW
    WHEN (OLD.channel IS DISTINCT FROM NEW.channel)
    EXECUTE FUNCTION recipe_import_items_channel_fixed();
