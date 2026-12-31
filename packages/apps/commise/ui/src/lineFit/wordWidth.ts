/**
 * @module lineFit/wordWidth — how wide a word of a cooking line is, in em of its own size, from the generated tables.
 *
 * @pattern Adapter over the generated tables — text and face in, em out
 */
import { BREAKS, SOFT_HYPHEN, ZERO_WIDTH_SPACE } from './breaks.js';
import {
    ADVANCES,
    CHARS,
    INTER_SEMIBOLD,
    KERN_PAIRS,
    KERNS,
    MANROPE_SEMIBOLD,
    UNITS_PER_EM,
} from './lineWidths.generated.js';

/** A face a width table is held for. */
export type TableFace = 'interRegular' | 'interSemibold' | 'manropeSemibold';

/** One face's widths as the generator writes them. */
interface WidthTable {
    readonly unitsPerEm: number;
    readonly chars: string;
    readonly advances: readonly number[];
    readonly kernPairs: string;
    readonly kerns: readonly number[];
}

/** One face's widths, ready to look up. */
function lookupOf(table: WidthTable): {
    readonly unitsPerEm: number;
    readonly advances: ReadonlyMap<string, number>;
    readonly kerns: ReadonlyMap<string, number>;
} {
    return {
        unitsPerEm: table.unitsPerEm,
        advances: new Map(Array.from(table.chars, (char, index) => [char, table.advances[index] ?? table.unitsPerEm])),
        kerns: new Map(table.kerns.map((value, index) => [table.kernPairs.slice(index * 2, index * 2 + 2), value])),
    };
}

const TABLES: Readonly<Record<TableFace, ReturnType<typeof lookupOf>>> = {
    interRegular: lookupOf({
        unitsPerEm: UNITS_PER_EM,
        chars: CHARS,
        advances: ADVANCES,
        kernPairs: KERN_PAIRS,
        kerns: KERNS,
    }),
    interSemibold: lookupOf(INTER_SEMIBOLD),
    manropeSemibold: lookupOf(MANROPE_SEMIBOLD),
};

/**
 * The width of one word in em. A character the table does not hold counts a whole em, so an unknown word steps down or
 * breaks rather than overflows. Pure.
 *
 * @param word - One word, with any punctuation attached to it.
 * @param face - The face it is drawn in.
 * @returns The width in em of the size the word is set at.
 */
export function wordWidthEm(word: string, face: TableFace = 'interRegular'): number {
    const { unitsPerEm, advances, kerns } = TABLES[face];
    let units = 0;
    let previous = '';

    for (const char of word
        .normalize('NFC')
        .replaceAll(SOFT_HYPHEN, '')
        .replaceAll('\ufeff', '')
        .replaceAll(ZERO_WIDTH_SPACE, '')) {
        units += (advances.get(char) ?? unitsPerEm) + (kerns.get(previous + char) ?? 0);
        previous = char;
    }

    return units / unitsPerEm;
}

/** The width in em of a line's widest word. Pure. */
export function widestWordEm(text: string, face: TableFace = 'interRegular'): number {
    return Math.max(0, ...text.split(BREAKS).map((word) => wordWidthEm(word, face)));
}
