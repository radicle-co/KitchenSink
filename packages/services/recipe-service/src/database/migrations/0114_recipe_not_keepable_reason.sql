-- ERASELIST 2A: why a recipe cannot stay public when its cook erases the account. The owner's list sends the word, and account
-- erasure's donate step publishes only a recipe that has none, so the two cannot disagree.
--
-- The order is part of the rule. What stays is said first: a public, published recipe that the read rule does not hold from
-- readers has no word, also when it owes a statement. Then `tooClose` stands before `source`, two of the read rule's own terms,
-- so that `source` never stands for a wording hold. A new term of `recipe_held_from_readers` gets its own word here in the same
-- migration, or `source` stands for it.
--
-- Not PARALLEL SAFE: two of the functions it calls are not.
CREATE FUNCTION recipe_not_keepable_reason(r recipes, private_only_keys jsonb) RETURNS text AS $$
    SELECT CASE
        WHEN r.visibility = 'public' AND r.status = 'published' AND NOT recipe_held_from_readers(r, private_only_keys) THEN NULL
        WHEN recipe_is_from_person(r.id) THEN 'fromPerson'
        WHEN r.wording_hold THEN 'tooClose'
        WHEN recipe_held_from_readers(r, private_only_keys) THEN 'source'
        WHEN recipe_holds_private_food(r.id) THEN 'privateFood'
        WHEN recipe_needs_statement(r.id) THEN 'statementMissing'
    END;
$$ LANGUAGE sql STABLE SET search_path = pg_catalog, public, pg_temp;
