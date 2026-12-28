/**
 * The order of generated files and pinned lists: by UTF-16 code unit, so that it is the same on every machine. A
 * locale's collation is not.
 */

/**
 * Compare two strings by their code units.
 *
 * @param left - Any string.
 * @param right - Any string.
 * @returns A negative number, a positive number or zero, as `Array.prototype.sort` reads it.
 */
export function byCodeUnit(left: string, right: string): number {
    if (left < right) {
        return -1;
    }

    return left > right ? 1 : 0;
}
