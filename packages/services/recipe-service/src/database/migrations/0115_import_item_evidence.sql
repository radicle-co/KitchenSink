-- 0115 — an import item holds what its pasted page says about itself, and the wording the cook saw (T085).
--
-- `evidence` is one document because its facts are set, kept and cleared together, and no query reads a part of it. It
-- stands only on a pasted item that still holds its recipe, so the claim of a save clears it with the payload. The two
-- wording columns are the attestation key of the item's statement (recipe-core's closed lists), never the text.
--
-- Expand-only (ADR-0035): every new column is nullable, so the running release's inserts keep working. Each CHECK is added
-- NOT VALID, which binds every new write at once; 0116 scans the existing rows under a lighter lock.
--
-- ⚠️ Bounded wait: ALTER TABLE takes ACCESS EXCLUSIVE on the table. A deploy that cannot take it in 5 s fails and a re-run
-- retries it (`migrationLockTimeout.test.ts` holds the rule).
SET LOCAL lock_timeout = '5s';

ALTER TABLE recipe_import_items
    ADD COLUMN evidence jsonb,
    ADD COLUMN statement_wording_version text,
    ADD COLUMN statement_wording_locale text;

ALTER TABLE recipe_import_items
    ADD CONSTRAINT recipe_import_items_evidence_paste
        CHECK (evidence IS NULL OR (channel = 'paste' AND payload IS NOT NULL)) NOT VALID,
    ADD CONSTRAINT recipe_import_items_statement_wording_pair
        CHECK ((statement_wording_version IS NULL) = (statement_wording_locale IS NULL)) NOT VALID,
    ADD CONSTRAINT recipe_import_items_statement_wording_stated
        CHECK (statement_wording_version IS NULL OR statement_kind IS NOT NULL) NOT VALID;
