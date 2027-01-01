/**
 * Where a text writes a pronunciation: in brackets or between slashes, at most three words (FR-053).
 *
 * @pattern Specification
 */

/** Where a stretch starts and ends in the text that was read. */
export type WordSpan = readonly [start: number, end: number];

const BRACKETED = /\(([^()]*)\)|\[([^[\]]*)\]|（([^（）]*)）/gu;
/** Between slashes, and no slash of a fraction or of a unit such as km/h opens one. */
const SLASHED = /(?<![\p{L}\p{N}])\/(?=([^/]*)\/(?![\p{L}\p{N}]))/gu;
const PRONUNCIATION_WORDS = 3;

function pronunciationsOf(text: string): WordSpan[] {
    return [BRACKETED, SLASHED].flatMap((pattern) =>
        Array.from(text.matchAll(pattern)).flatMap((match): WordSpan[] => {
            // One group takes part in a match, and `join` writes the others as nothing.
            const inner = match.slice(1).join('');
            const start = match.index + 1;
            const isShort = inner.trim().split(/\s+/u).length <= PRONUNCIATION_WORDS;

            return isShort ? [[start, start + inner.length]] : [];
        }),
    );
}

/** Each offset that the spans cover, so that one lookup costs the same in a long text. */
export function offsetsOf(spans: readonly WordSpan[]): ReadonlySet<number> {
    return new Set(spans.flatMap(([start, end]) => Array.from({ length: end - start }, (_, index) => start + index)));
}

/** The offsets of a text that stand in a pronunciation. */
export function pronouncedOffsetsOf(text: string): ReadonlySet<number> {
    return offsetsOf(pronunciationsOf(text));
}
