/**
 * The two rules of format 1 that the look-alike derivation and the comparison both read.
 */

/**
 * One spelling for the signs that look alike: 0 as o, and 1 and i as l.
 *
 * @param text - Lower-case text.
 * @returns The text in that spelling.
 */
export function oneSpellingOf(text: string): string {
    return text.replace(/[i1]/g, 'l').replace(/0/g, 'o');
}

/**
 * Lower case by the pinned simple mapping, and the final sigma as the sigma: the mapping leaves it alone.
 *
 * @param lowercase - Simple_Case_Mapping to lower case.
 * @param codePoint - Any code point.
 * @returns Its lower case.
 */
export function lowerCodePointOf(lowercase: ReadonlyMap<number, number>, codePoint: number): number {
    return codePoint === 0x3c2 ? 0x3c3 : (lowercase.get(codePoint) ?? codePoint);
}
