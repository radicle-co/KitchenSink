/**
 * The named flows no runner row holds. The runner fails open on an id it does not know (CI relies on that), so
 * a mistyped `--flows` name would run the whole tier; the door refuses it first, before the device lock and the
 * room check.
 *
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
    `maestro:lanes: no such flow: ${unknown.join(', ')}. ` +
    'Use the full flow id without a .yaml suffix, such as recipes/sourceStatementPaidSite. Nothing was started.';

/**
 * The door's refusal for a run that named flows the runner has no row for.
 *
 * @param selection - The flows named on the command line, or `all` or `changed`, which name none.
 * @param known - Reads every flow id the runner's plan holds; not called when no flow was named.
 * @returns The refusal line, or `undefined` when the run may go on.
 */
export const refusalForUnknownFlows = (
    selection: 'all' | 'changed' | readonly string[],
    known: () => readonly string[],
): string | undefined => {
    if (typeof selection === 'string') {
        return undefined;
    }

    const unknown = unknownFlowIds(selection, known());

    return unknown.length > 0 ? unknownFlowRefusal(unknown) : undefined;
};
