-- 0123 — validates what 0122 added NOT VALID. It takes no lock that stops a reader or a writer.
SET LOCAL lock_timeout = '5s';

ALTER TABLE recipes VALIDATE CONSTRAINT recipes_giver_name_shape;
