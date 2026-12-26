/**
 * Steps 1 and 3 to 7 of format 1: turn a text of assigned characters into the text that is cut into words.
 */
import { isInRanges } from '../codePointRanges.js';
import { DEFAULT_IGNORABLE, LOWERCASE, MARK, REMOVED_CONTROL } from '../unicode17/classes.generated.js';
import { GAP_SIGNS } from '../unicode17/lookAlikes.generated.js';
import { lowerCodePointOf } from './spellingRules.js';

const GAPS: ReadonlySet<string> = new Set(GAP_SIGNS);

const LOWER: ReadonlyMap<number, number> = new Map(
    Array.from({ length: LOWERCASE.length / 2 }, (_, pair) => [LOWERCASE[pair * 2] ?? 0, LOWERCASE[pair * 2 + 1] ?? 0]),
);

/** The tatweel and the three annotation characters: they show nothing inside a word. */
const TATWEEL = 0x640;
const ANNOTATION_FIRST = 0xfff9;
const ANNOTATION_LAST = 0xfffb;

/** The half-width voicing marks. They are letters, but NFKD makes marks of them. */
const HALF_WIDTH_VOICING: ReadonlySet<number> = new Set([0xff9e, 0xff9f]);

function isInvisible(codePoint: number): boolean {
    return (
        codePoint === TATWEEL ||
        (codePoint >= ANNOTATION_FIRST && codePoint <= ANNOTATION_LAST) ||
        isInRanges(DEFAULT_IGNORABLE, codePoint) ||
        isInRanges(REMOVED_CONTROL, codePoint)
    );
}

/** A surrogate that has no partner: a character removed between two of them must not join them into one. */
function isLoneSurrogate(codePoint: number): boolean {
    return codePoint >= 0xd800 && codePoint <= 0xdfff;
}

/**
 * Steps 1, 3 and 4: a gap sign or a lone surrogate becomes a space, invisible characters go, and a mark that repeats in one run of marks
 * goes. The last one also bounds the time that NFKD and NFC can take.
 */
function prepare(text: string): string {
    const kept: string[] = [];
    let run = new Set<string>();

    for (const written of text) {
        const isGap = GAPS.has(written) || isLoneSurrogate(written.codePointAt(0) ?? 0);
        const character = isGap ? ' ' : written;
        const codePoint = character.codePointAt(0) ?? 0;

        if (isInvisible(codePoint)) {
            continue;
        }

        if (!isInRanges(MARK, codePoint) && !HALF_WIDTH_VOICING.has(codePoint)) {
            if (run.size > 0) {
                run = new Set();
            }
        } else if (run.has(character)) {
            continue;
        } else {
            run.add(character);
        }

        kept.push(character);
    }

    return kept.join('');
}

function lowerCaseOf(character: string): string {
    const codePoint = character.codePointAt(0) ?? 0;

    return String.fromCodePoint(lowerCodePointOf(LOWER, codePoint));
}

/**
 * Clean a text. NFKD can make the characters that the first pass removes, split a letter into a letter and its mark, and
 * join two runs of marks, so the pass runs again after it.
 *
 * @param text - A text with no unassigned code point, default-ignorables apart.
 * @returns The text to cut.
 */
export function cleanText(text: string): string {
    return Array.from(prepare(prepare(text).normalize('NFKD')), lowerCaseOf).join('');
}
