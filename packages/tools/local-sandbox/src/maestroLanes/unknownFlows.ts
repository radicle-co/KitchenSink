/**
 * The named flows no runner row holds. The runner fails open on an id it does not know (CI relies on that), so a mistyped
 * `--flows` name would run the whole tier; the door refuses it first, before the device lock and the room check.
 *
 * @pattern Specification - a predicate over the named ids and the runner's plan, kept apart from the run that acts on it
 * @param named - The ids named on the command line.
 * @param known - Every flow id the runner's plan holds.
 * @returns The named ids that are not known, in the order given.
 */
export const unknownFlowIds = (named: readonly string[], known: readonly string[]): readonly string[] =>
    named.filter((id) => !known.includes(id));

/**
 * The refusal text for unknown flow ids.
 *
 * @param unknown - The ids from `unknownFlowIds`, never empty.
 * @returns One line naming every id and what to do.
 */
export const unknownFlowRefusal = (unknown: readonly string[]): string =>
    `maestro:lanes: no such flow: ${unknown.join(', ')}. Use the full flow id, such as recipes/sourceStatementPaidSite. ` +
    'Nothing was started.';
