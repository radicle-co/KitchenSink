/**
 * Steps 9 and 10 of format 1: strip the marks of a word and map its characters.
 */
import { isInRanges, rangeIndexOf } from '../codePointRanges.js';
import { DECIMAL_NUMBER, MARK, NUMBER } from '../unicode17/classes.generated.js';
import { LOOK_ALIKES } from '../unicode17/lookAlikes.generated.js';
import { CYRILLIC, GREEK, LATIN } from '../unicode17/scripts.generated.js';

const ROWS: ReadonlyMap<string, string> = new Map(Object.entries(LOOK_ALIKES));

/** The Persian yeh and kaf, which honest keyboards type for the Arabic ones. */
const PERSIAN: ReadonlyMap<string, string> = new Map([
    ['\u06cc', '\u064a'],
    ['\u06a9', '\u0643'],
]);

/** The points of Arabic and Hebrew that a writer may leave out: ranges of code points. No other mark is optional. */
const OPTIONAL_POINTS = [
    0x591, 0x5bd, 0x5bf, 0x5bf, 0x5c1, 0x5c2, 0x5c4, 0x5c5, 0x5c7, 0x5c7, 0x64b, 0x652, 0x670, 0x670,
];

const CYRILLIC_IE = '\u0435';

/** Whether a letter has a row in the look-alike table. */
export function hasLookAlike(character: string): boolean {
    return ROWS.has(character);
}

/** Whether a mark stays on the letter or number before it. */
function keepsMark(base: string, mark: string): boolean {
    if (isInRanges(OPTIONAL_POINTS, mark.codePointAt(0) ?? 0)) {
        return false;
    }

    const codePoint = base.codePointAt(0) ?? 0;

    if (
        base === CYRILLIC_IE ||
        isInRanges(LATIN, codePoint) ||
        isInRanges(GREEK, codePoint) ||
        isInRanges(NUMBER, codePoint)
    ) {
        return false;
    }

    // Another Cyrillic letter keeps a mark only when the two are one letter, such as the short i.
    return !isInRanges(CYRILLIC, codePoint) || Array.from(`${base}${mark}`.normalize('NFC')).length === 1;
}

function stripMarks(word: string): string[] {
    const kept: string[] = [];
    let base = '';

    for (const character of word) {
        if (!isInRanges(MARK, character.codePointAt(0) ?? 0)) {
            base = character;
            kept.push(character);
        } else if (keepsMark(base, character)) {
            kept.push(character);
        }
    }

    return kept;
}

/** A digit's value is its place in its block of ten. */
function digitOf(character: string): string | undefined {
    const codePoint = character.codePointAt(0) ?? 0;
    const range = rangeIndexOf(DECIMAL_NUMBER, codePoint);

    return range === -1 ? undefined : String((codePoint - (DECIMAL_NUMBER[range * 2] ?? 0)) % 10);
}

/**
 * Fold a word.
 *
 * @param word - One word or unit from the cut.
 * @returns The word as it is compared.
 */
export function foldWord(word: string): string {
    return stripMarks(word)
        .map((character) => digitOf(character) ?? PERSIAN.get(character) ?? ROWS.get(character) ?? character)
        .join('')
        .replace(/[i1]/g, 'l')
        .replace(/0/g, 'o')
        .normalize('NFC');
}
