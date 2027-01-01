-- 0117 — a recipe id that an erasure job saved as removed has an entry in `removed_media_keys`. The entry may be
-- `null`: the recipe was removed before a job could keep its key.
--
-- The table lock comes first. A fill that ran before it could deadlock with a running erasure. Each save of a cook reads
-- this table, so the lock limit makes a blocked deploy fail instead of holding the saves up; a person runs it again.

SET LOCAL lock_timeout = '5s';

LOCK TABLE account_erasure_jobs IN ACCESS EXCLUSIVE MODE;

-- A `null` entry for each saved id, then the map as it was on top, so a key that is there stays.
UPDATE account_erasure_jobs
SET removed_media_keys =
        (SELECT jsonb_object_agg(removed.id, 'null'::jsonb)
         FROM jsonb_array_elements_text(removed_recipe_ids) AS removed(id))
        || COALESCE(removed_media_keys, '{}'::jsonb)
WHERE removed_recipe_ids <> '[]'::jsonb;

-- The name sorts after `erasure_jobs_removed_media_keys_check`, so a map that is no object is refused by that rule.
ALTER TABLE account_erasure_jobs ADD CONSTRAINT erasure_jobs_removed_recipes_keyed_check CHECK (
    COALESCE(removed_recipe_ids, '[]'::jsonb)
        <@ COALESCE(jsonb_path_query_array(removed_media_keys, '$.keyvalue().key'), '[]'::jsonb));
