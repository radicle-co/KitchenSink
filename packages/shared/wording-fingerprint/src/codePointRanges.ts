/**
 * The index of the range that holds a code point.
 *
 * @param ranges - Sorted, inclusive ranges, flat: first, last, first, last.
 * @param codePoint - Any code point.
 * @returns The index of the range, counted in ranges, or -1 when none holds it.
 */
export function rangeIndexOf(_ranges: readonly number[], _codePoint: number): number {
    return -1;
}
