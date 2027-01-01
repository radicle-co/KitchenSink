/** @module timeParts — a written time cut into figures and units, so the narrowest page can set the units small. */

/** One piece of a time. */
export interface TimePart {
    readonly text: string;
    readonly unit: boolean;
}

/**
 * The pieces of "19 min" or "1 h 05".
 *
 * @param time - As `timeText` writes it.
 * @returns The figures, the spaces and the units, in order. Pure.
 */
export function timeParts(time: string): readonly TimePart[] {
    return time
        .split(/(\d+(?::\d+)?|\s+)/u)
        .filter((text) => text !== '')
        .map((text) => ({ text, unit: !/^(\d|\s)/u.test(text) }));
}
