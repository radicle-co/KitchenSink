-- ERASELIST 2A: why a recipe cannot stay public when its cook erases the account. The owner's list sends the word, and account
-- erasure's donate step publishes only a recipe that has none, so the two cannot disagree.
--
-- The order is part of the rule. `tooClose` and `source` are two of the read rule's own terms, asked in that order so that
-- `source` never stands for a wording hold. The public and published line stands after the held rule on purpose: a held public
-- recipe is deleted, and a public one that is not held stays, also when it owes a statement.
--
-- Not PARALLEL SAFE: two of the functions it calls are not.
CREATE FUNCTION recipe_not_keepable_reason(r recipes, private_only_keys jsonb) RETURNS text AS $$
    SELECT CASE
        WHEN recipe_is_from_person(r.id) THEN 'fromPerson'
        WHEN r.wording_hold THEN 'tooClose'
        WHEN recipe_held_from_readers(r, private_only_keys) THEN 'source'
        WHEN r.visibility = 'public' AND r.status = 'published' THEN NULL
        WHEN recipe_holds_private_food(r.id) THEN 'privateFood'
        WHEN recipe_needs_statement(r.id) THEN 'statementMissing'
    END;
$$ LANGUAGE sql STABLE SET search_path = pg_catalog, public, pg_temp;
