# 0109: A recipe from another person can be public with the cook's recorded confirmation

- **Status:** Accepted
- **Date:** 2026-12-08
- **Amends:** [ADR-0097](0097-a-recipe-has-one-state-model-and-only-commise-changes-a-confirmed-source.md) Decision 2, the
  bullet "A recipe from another person stays private for now". Also ADR-0097's own amendment of
  [ADR-0082](0082-recipes-are-an-open-library-of-facts-cooks-words-and-gated-public-domain.md) §1 and §5 (its header
  lines "Amends: ADR-0082 §1 and §5: a recipe from another person is private for now"). A recipe the cook states is
  from another person can be public while an open grant exists (owner, "Attestation in 003B", 2026-12-07).
- **Supersedes:** [ADR-0105](0105-a-held-recipe-is-hidden-never-made-private.md) Decision 7, the sentence "A cleared
  correction does not make a 'from another person' recipe readable. It stays hidden until spec 016's family source type
  ships and the cook confirms the giver agreed", and the clause that PR 5 adds that term. The grant is that term. Decision
  8 of ADR-0105 is not amended: the kept set stays "public, published, not deleted by the cook and not held from readers". The wrapper below
  makes a granted recipe not held.
- **Supersedes:** [ADR-0106](0106-a-correction-hold-has-two-ways-back-each-one-audited-record.md) Decision 6, in part.
  The fourth term is reached through the wrapper `recipe_from_person_unpermitted`. The guard checks that the newest
  held body calls `recipe_is_from_person(` or the wrapper, and that the wrapper keeps `recipe_is_from_person`.
- **Supersedes:** [ADR-0095](0095-a-recorded-source-is-kept-and-a-recipe-is-public-only-with-a-statement.md), the
  rule that a recipe the cook states is from another person stays out of Public. It can be public with an open grant.
  Also its clone rule, in part: a clone whose own origin is `person` takes a statement row too, and another account's
  row goes before the owner's.
- **Relates to:** [ADR-0102](0102-public-versions-of-imported-recipes.md): the public version of an import is a
  separate path, and this ADR does not change it. [ADR-0108](0108-a-bulk-import-item-can-state-from-another-person.md):
  an import item can state "From another person". [ADR-0105](0105-a-held-recipe-is-hidden-never-made-private.md): a revoke
  hides and never makes private. [ADR-0035](0035-schema-stacks-decoupled-from-service-deploys.md): schema ahead of the
  service. [ADR-0073](0073-free-tier-private-slots.md): slots.
- **Drivers:** owner rulings of 2026-12-07 (the attestation is built in 003B, and ships dark), and spec
  [003B](../../../specs/003B-public-rewrite/spec.md) requirement FR-093 (User Story 7).

## Context

A recipe the cook states is "from another person" has been private-only since ADR-0095, and ADR-0106 made the read rule
hide it after a correction clears. The owner ruled that such a recipe can be public when the cook confirms that the
person who gave it agreed. The confirmation must be a record that nobody edits, it must never block a private save, and
the feature must ship dark, so that no stage can store a grant until it is switched on.

## Decision

1. **A grant is an append-only act on the recipe.** The table `recipe_giver_permissions` holds three acts: `granted`,
   `revoked` and `namingWithdrawn`. Every act keys on `recipe_ref`, which is kept after the recipe is deleted, with one
   `UNIQUE (recipe_ref, act)`. No act is updated or deleted, with two exceptions: the erasure and the test-account reset replace the actor id by a token, and a recipe delete sets `recipe_id` to NULL while `recipe_ref` is kept. A grant stores the wording key and version, its locale,
   whether it names the giver, and the server's terms version (`GIVER_PERMISSION_TERMS_VERSION`, a constant in
   `recipe-core` until a terms record exists). The table holds no free text. `family_ref` is the
   top of the same owner's copy chain at the grant, stamped by the database and never changed.
2. **The read term is a wrapper.** `recipe_held_from_readers` keeps its signature and key format. Its fourth term becomes
   `recipe_from_person_unpermitted(r.id)`: from-person AND NOT (`r.origin = 'person'` AND an open grant). Only a recipe whose origin is `person` can take a grant. A recipe that is from another person only by an attestation stays `unstated`, and the grant route refuses it with `NOT_FROM_PERSON`. An open
   grant is a `granted` act with no `revoked` act. With no grant row the wrapper answers what ADR-0106 answered, so
   schema-ahead and rollback fail closed. A recipe made public again after private asks for no new tick: the grant
   belongs to the recipe. An edit never asks for one. Edits still pass the wording and source checks.
3. **The giver's name.** `recipes.giver_name` is NULL or 1 to 100 trimmed characters. A deferred consent trigger accepts a
   name only while an open grant exists with `names_giver` true and no `namingWithdrawn` act exists. Every writer that
   ends the permission clears the name in the same transaction.
4. **Revoke is staff-only and final.** Only the staff route writes `revoked`, with a reason from a closed list. A
   revoke hides the recipe and never makes it private (ADR-0105 D1). It clears `giver_name` and writes `namingWithdrawn`
   in the same transaction, when a name is stored. There is no re-grant and no staff lift. A
   revoke refuses every later grant in the cook's family of copies. The family relies on a live account's recipes
   only ever being soft-deleted. A cook takes a granted recipe
   from view only by making it private, under the slot rules.
5. **The cook can withdraw the name.** It is its own Command, a cook route with an owner check, never toggled. It writes
   `namingWithdrawn` and clears `giver_name` in one transaction when a name is stored, and answers `200` on a replay. A
   name withdrawn once stays withdrawn. A grant replay never replaces a stored name.
6. **The release toggle gates only the grant Command.** With `GIVER_PERMISSION_ENABLED` unset the route answers `404`, and
   the owner read reports `unavailable` only when the recipe has no grant row. With a grant it reports `granted` or
   `revoked` whatever the toggle says. The read rule is not switched, because a database switch would let grants pile up
   while dark and publish all of them at once, with no write to trigger the cache purge. Turning the toggle off later
   leaves granted recipes public.
7. **Purge.** Every write that clears `giver_name` purges the recipe's cached public copies, extending ADR-0105 D9: the
   cook's removal, the staff revoke, erasure, and a correction away from `fromPerson`. `giver_name` is never written into
   `recipe_versions` snapshots or their archive.
8. **Erasure keeps a granted recipe public.** It tokenizes the act's cook id and clears the name. The donate step still
   refuses a from-person recipe.
9. **Switch-on.** The toggle is turned on in its own reviewed change. Its preconditions: the slice has shipped, the
   confirmation wording is approved, and the stage's worker clears `giver_name` and tokenizes the acts' cook id for a
   kept granted recipe. The same change replaces two shipped strings in `features/recipes/src/actions/messages.ts` by
   new keys: `hintPerson` by `hintPersonShareable`, and `publicRefusal.fromPerson` by `publicRefusal.fromPersonNoPermission`
   (no open grant) and `publicRefusal.fromPersonRevoked` (a revoked grant). The orchestration picks the key and no
   component takes a flag. With the toggle off, a revoked grant still shows
   the shipped `publicRefusal.fromPerson`, while the owner read keeps reporting `revoked` (decision 6).
10. **Interim notice route.** The staff revoke is the route that spec 016's notice handling calls later.

| Situation                                      | Effect                                                                                                                                        |
| ---------------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------- |
| Schema ahead of the service and worker         | An empty table makes the wrapper equal `recipe_is_from_person`, so the read rule is the one of ADR-0106.                                      |
| Feature dark                                   | The only writer of a grant refuses, so no grant row exists and the lifting arm cannot fire.                                                   |
| Service rolled back after switch-on            | The database still lifts granted rows. The old write side refuses to keep such a recipe public on edit. That degrades the feature and closes. |
| Grant row missing or revoked                   | The wrapper is true and the recipe is held.                                                                                                   |
| Grant on a recipe whose origin is not `person` | The insert trigger refuses it, and the wrapper still requires the origin.                                                                     |

## Consequences

- A from-person recipe can be public, and the read rule stays one function. Each row that reaches the fourth term
  costs one more function call, and a from-person row also pays the grant probes. The recipe-list k6 run records it.
- A revoke is final. The cook can state the recipe again as a new recipe.
- Rolling the worker back past the erasure step after switch-on needs a forward fix.
- ADR-0095, ADR-0105 and ADR-0106 each gain a "Superseded in part by" line, and ADR-0097 and ADR-0082 gain "Amended by".

## One-way doors

- The table's shape and its act names, and "no re-grant after revoke".
- The wire fields `giverPermission` and `giverName`.
- The wrapper as the guarded form of the fourth term.
- Erasure keeping a granted recipe public with the name cleared.
- The wording key and version stored on each grant.

## Alternatives

- **A database switch on the read arm.** Rejected: grants would pile up while dark.
- **A cook revoke.** Rejected: a cook could free slots by grant, publish and revoke, and the owner ruled revoke staff-only.
- **Erasure removes a granted recipe.** Rejected by the owner: the recipe stays public with the name cleared.
- **A fifth read term for revoked grants.** Rejected: it fails open for a recipe with no grant row.
