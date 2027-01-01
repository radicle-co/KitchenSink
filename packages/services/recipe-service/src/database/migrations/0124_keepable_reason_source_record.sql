-- A recipe with a source record (a cook's copy of a public version, or a public version its cook made private) cannot be made
-- public by account erasure (003B-FR-062a). It gets the word `source`. A public, published, readable version still has none:
-- the first arm answers it. The rest of the function is 0114's.
CREATE OR REPLACE FUNCTION recipe_not_keepable_reason(r recipes, private_only_keys jsonb) RETURNS text AS $$
    SELECT CASE
        WHEN r.visibility = 'public' AND r.status = 'published' AND NOT recipe_held_from_readers(r, private_only_keys) THEN NULL
        WHEN recipe_is_from_person(r.id) THEN 'fromPerson'
        WHEN r.wording_hold THEN 'tooClose'
        WHEN r.source_record_id IS NOT NULL OR recipe_held_from_readers(r, private_only_keys) THEN 'source'
        WHEN recipe_holds_private_food(r.id) THEN 'privateFood'
        WHEN recipe_needs_statement(r.id) THEN 'statementMissing'
    END;
$$ LANGUAGE sql STABLE SET search_path = pg_catalog, public, pg_temp;
