/**
 * @module lineFit/wordWidth — how wide a word of a cooking line is, in em of its own size, from the generated table.
 *
 * @pattern Adapter over the generated table — text in, em out
 */
import { BREAKS, SOFT_HYPHEN, ZERO_WIDTH_SPACE } from './breaks.js';
import { ADVANCES, CHARS, KERN_PAIRS, KERNS, UNITS_PER_EM } from './lineWidths.generated.js';

const advances: ReadonlyMap<string, number> = new Map(
    Array.from(CHARS, (char, index) => [char, ADVANCES[index] ?? UNITS_PER_EM]),
);

const kerns: ReadonlyMap<string, number> = new Map(
    KERNS.map((value, index) => [KERN_PAIRS.slice(index * 2, index * 2 + 2), value]),
);

/**
 * The width of one word in em. A character the table does not hold counts a whole em, so an unknown word steps down or
 * breaks rather than overflows. Pure.
 *
 * @param word - One word, with any punctuation attached to it.
 * @returns The width in em of the size the word is set at.
 */
export function wordWidthEm(word: string): number {
    let units = 0;
    let previous = '';

    for (const char of word
        .normalize('NFC')
        .replaceAll(SOFT_HYPHEN, '')
        .replaceAll('\ufeff', '')
        .replaceAll(ZERO_WIDTH_SPACE, '')) {
        units += (advances.get(char) ?? UNITS_PER_EM) + (kerns.get(previous + char) ?? 0);
        previous = char;
    }

    return units / UNITS_PER_EM;
}

/** The width in em of a line's widest word. Pure. */
export function widestWordEm(text: string): number {
    return Math.max(0, ...text.split(BREAKS).map(wordWidthEm));
}
