/**
 * The Script_Extensions lookup over the generated tables.
 */
import { rangeIndexOf } from '../codePointRanges.js';
import { SCRIPT_SET_OF_RANGE, SCRIPT_SET_RANGES, SCRIPT_SETS } from './scripts.generated.js';

/**
 * The Script_Extensions of a code point at Unicode 17.0.0.
 *
 * @param codePoint - Any code point.
 * @returns The script names, or none for a code point that the data does not list.
 */
export function scriptsOf(codePoint: number): readonly string[] {
    const range = rangeIndexOf(SCRIPT_SET_RANGES, codePoint);

    return range === -1 ? [] : (SCRIPT_SETS[SCRIPT_SET_OF_RANGE[range] ?? -1] ?? []);
}
