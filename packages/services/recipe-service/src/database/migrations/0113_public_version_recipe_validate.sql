-- 0113 — validates what 0112 added NOT VALID (T030). It takes no lock that stops a reader or a writer.
SET LOCAL lock_timeout = '5s';

ALTER TABLE recipes VALIDATE CONSTRAINT recipes_source_record_id_fkey;
ALTER TABLE recipes VALIDATE CONSTRAINT recipes_source_record_page_fkey;
ALTER TABLE recipes VALIDATE CONSTRAINT recipes_public_version_has_record;
ALTER TABLE recipes VALIDATE CONSTRAINT recipes_public_version_has_page_key;
ALTER TABLE recipes VALIDATE CONSTRAINT recipes_page_key_only_public_version;
ALTER TABLE recipes VALIDATE CONSTRAINT recipes_record_origins;
ALTER TABLE recipes VALIDATE CONSTRAINT recipes_commise_written_not_clone;
ALTER TABLE recipes VALIDATE CONSTRAINT recipes_wording_hold_public_version;
ALTER TABLE recipes VALIDATE CONSTRAINT recipes_engine_version_public_version;
ALTER TABLE recipes VALIDATE CONSTRAINT recipes_public_credit_value;
ALTER TABLE recipes VALIDATE CONSTRAINT recipes_public_credit_iff_record;
ALTER TABLE recipes VALIDATE CONSTRAINT recipes_public_attempts_check;
