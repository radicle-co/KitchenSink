/**
 * Why one of the cook's own recipes cannot stay public when the account is erased: the owner-only wire fact
 * `notKeepableReason`. The database decides it (`recipe_not_keepable_reason`), and the erasure worker calls the same function,
 * so the list and the erasure cannot disagree.
 *
 * The order is part of the rule. A public, published recipe that nothing holds from readers has no word (also when it owes a
 * statement). Otherwise the first word that applies wins: `fromPerson` (the cook said it is another person's), `tooClose`
 * (held for its wording), `source` (a source or a source correction holds it from readers), `privateFood` (a line uses a
 * private food), `statementMissing` (the cook has not said where the words come from).
 *
 * A word never changes its meaning. New words may be added, so the wire field is an open string.
 */
export type NotKeepableReason = 'fromPerson' | 'tooClose' | 'source' | 'privateFood' | 'statementMissing';
