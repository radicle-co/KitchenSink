/**
 * Lookup of a code point in a flat list of inclusive ranges, the form that the generated tables have.
 */
/**
 * The index of the range that holds a code point.
 *
 * @param ranges - Sorted, inclusive ranges, flat: first, last, first, last.
 * @param codePoint - Any code point.
 * @returns The index of the range, counted in ranges, or -1 when none holds it.
 */
export function rangeIndexOf(ranges: readonly number[], codePoint: number): number {
    let low = 0;
    let high = ranges.length / 2 - 1;

    while (low <= high) {
        const middle = (low + high) >> 1;

        if (codePoint < (ranges[middle * 2] ?? 0)) {
            high = middle - 1;
        } else if (codePoint > (ranges[middle * 2 + 1] ?? 0)) {
            low = middle + 1;
        } else {
            return middle;
        }
    }

    return -1;
}

/** Whether one of the ranges holds the code point. */
export function isInRanges(ranges: readonly number[], codePoint: number): boolean {
    return rangeIndexOf(ranges, codePoint) !== -1;
}
