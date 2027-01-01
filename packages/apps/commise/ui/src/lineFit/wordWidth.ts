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

/**
 * The faces a text is measured in: a name in Manrope, a button or a control in Inter SemiBold, and `interRegular` for
 * body text whose lines are counted.
 */
export type LabelFace = 'interRegular' | 'interSemibold' | 'manropeSemibold';

/**
 * Em added to a SemiBold width. The generator reads kerning with opentype.js, which also skips pairs that widen, so a
 * browser draws some words wider than the table: up to 0.018 em ("Timer started" in Inter, "fl" words in Manrope). A
 * label measured short would wrap, or a word would break with no hyphen.
 */
const SEMIBOLD_RESERVE_EM = 0.03;

/** One face's widths and kerning pairs, in its own units, as the generator writes them. */
export interface WidthTable {
    readonly unitsPerEm: number;
    readonly chars: string;
    readonly advances: readonly number[];
    readonly kernPairs: string;
    readonly kerns: readonly number[];
}

/** One face's widths, ready to look up. */
function lookupOf(
    table: WidthTable,
    reserveEm: number,
): {
    readonly unitsPerEm: number;
    readonly reserveEm: number;
    readonly advances: ReadonlyMap<string, number>;
    readonly kerns: ReadonlyMap<string, number>;
} {
    return {
        unitsPerEm: table.unitsPerEm,
        reserveEm,
        advances: new Map(Array.from(table.chars, (char, index) => [char, table.advances[index] ?? table.unitsPerEm])),
        kerns: new Map(table.kerns.map((value, index) => [table.kernPairs.slice(index * 2, index * 2 + 2), value])),
    };
}

const TABLES: Readonly<Record<LabelFace, ReturnType<typeof lookupOf>>> = {
    interRegular: lookupOf(
        { unitsPerEm: UNITS_PER_EM, chars: CHARS, advances: ADVANCES, kernPairs: KERN_PAIRS, kerns: KERNS },
        0,
    ),
    interSemibold: lookupOf(INTER_SEMIBOLD, SEMIBOLD_RESERVE_EM),
    manropeSemibold: lookupOf(MANROPE_SEMIBOLD, SEMIBOLD_RESERVE_EM),
};

/**
 * The width of one word in em. A character the table does not hold counts a whole em, so an unknown word steps down or
 * breaks rather than overflows. Pure.
 *
 * @param word - One word, with any punctuation attached to it.
 * @param face - The face it is drawn in.
 * @returns The width in em of the size the word is set at.
 */
export function wordWidthEm(word: string, face: LabelFace): number {
    const { unitsPerEm, reserveEm, advances, kerns } = TABLES[face];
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

    return previous === '' ? 0 : units / unitsPerEm + reserveEm;
}

/** The width in em of a line's widest word. Pure. */
export function widestWordEm(text: string, face: LabelFace): number {
    return Math.max(0, ...text.split(BREAKS).map((word) => wordWidthEm(word, face)));
}
