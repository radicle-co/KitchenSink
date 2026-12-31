/**
 * The first sign that stands in place of a letter inside a word (FR-053): a small capital or sound sign, a sign that
 * looks like Latin letters, a boxed letter, or a blank narrower than a space.
 *
 * @pattern Specification
 */
import { isBoxedLatin, isStandInLetter, isStandInSign } from '@kitchensink/wording-fingerprint/stand-ins';

/** Where a refused word starts and ends in the text that was read. */
export type WordSpan = readonly [start: number, end: number];

const LETTER = /^\p{L}$/u;
const LATIN_LETTER = /^(?=\p{L})\p{Script=Latin}$/u;
const MARK = /^\p{M}$/u;
const DIGIT = /^\p{Nd}$/u;
/** The blanks narrower than a space. Between a number and its unit each is honest. */
const NARROW_BLANK = /^[\u2005\u2006\u2008-\u200a\u202f\u205f]$/u;
/** Built by the constructor: the `v` flag needs a newer language target than a literal may name. */
const FLAG = new RegExp('\\p{RGI_Emoji_Flag_Sequence}', 'gv');
const BRACKETED = /\(([^()]*)\)|\[([^[\]]*)\]|（([^（）]*)）/gu;
/** Between slashes, and no slash of a fraction or of a unit such as km/h opens one. */
const SLASHED = /(?<![\p{L}\p{N}])\/(?=([^/]*)\/(?![\p{L}\p{N}]))/gu;
const PRONUNCIATION_WORDS = 3;

interface Character {
    readonly value: string;
    readonly codePoint: number;
    readonly offset: number;
}

function charactersOf(text: string): Character[] {
    let offset = 0;

    return Array.from(text, (value) => {
        const character = { value, codePoint: value.codePointAt(0) ?? 0, offset };

        offset += value.length;

        return character;
    });
}

/** The stretches of the text that are a pronunciation: in brackets or between slashes, and short. */
function pronunciationsOf(text: string): WordSpan[] {
    return [BRACKETED, SLASHED].flatMap((pattern) =>
        Array.from(text.matchAll(pattern)).flatMap((match): WordSpan[] => {
            const inner = match.slice(1).find((group) => group !== undefined) ?? '';
            const start = match.index + 1;
            const isShort = inner.trim().split(/\s+/u).length <= PRONUNCIATION_WORDS;

            return isShort ? [[start, start + inner.length]] : [];
        }),
    );
}

/** Each offset that the spans cover, so that one lookup costs the same in a long text. */
function offsetsOf(spans: readonly WordSpan[]): ReadonlySet<number> {
    return new Set(spans.flatMap(([start, end]) => Array.from({ length: end - start }, (_, index) => start + index)));
}

/** The offsets of a text that stand in a pronunciation. */
export function pronouncedOffsetsOf(text: string): ReadonlySet<number> {
    return offsetsOf(pronunciationsOf(text));
}

/**
 * For each character, the value of the nearest one before it and after it that is not skipped. One pass for each side,
 * so that a long run of signs costs no more than a text.
 */
function neighboursOf(
    characters: readonly Character[],
    skips: (character: Character) => boolean,
): { before: string[]; after: string[] } {
    const nearest = (ordered: readonly Character[]): string[] => {
        let last = '';

        return ordered.map((character) => {
            const found = last;

            if (!skips(character)) {
                last = character.value;
            }

            return found;
        });
    };

    return { before: nearest(characters), after: nearest([...characters].reverse()).reverse() };
}

/**
 * The first stretch of a cleaned text where a sign stands in place of a letter.
 *
 * @param text - A text with no invisible sign.
 * @returns The run of letters around that sign, or `undefined` when none does.
 */
export function lookAlikeSpan(text: string): WordSpan | undefined {
    const characters = charactersOf(text);
    const flags = offsetsOf(
        Array.from(text.matchAll(FLAG), (match): WordSpan => [match.index, match.index + match[0].length]),
    );
    const pronounced = pronouncedOffsetsOf(text);
    const isBoxed = ({ codePoint, offset }: Character): boolean => isBoxedLatin(codePoint) && !flags.has(offset);
    const isSign = (character: Character): boolean => isStandInSign(character.codePoint) || isBoxed(character);
    const isNarrow = ({ value }: Character): boolean => NARROW_BLANK.test(value);
    const isMark = ({ value }: Character): boolean => MARK.test(value);
    const besideSigns = neighboursOf(characters, (character) => isMark(character) || isSign(character));
    const besideBlanks = neighboursOf(characters, (character) => isMark(character) || isNarrow(character));

    const standsIn = (character: Character, index: number): boolean => {
        if (isStandInLetter(character.codePoint)) {
            return !pronounced.has(character.offset);
        }

        const isAfterLatin = LATIN_LETTER.test(besideSigns.before.at(index) ?? '');
        const isBeforeLatin = LATIN_LETTER.test(besideSigns.after.at(index) ?? '');

        if (isStandInSign(character.codePoint)) {
            return isAfterLatin && isBeforeLatin;
        }

        if (isBoxed(character)) {
            return isAfterLatin || isBeforeLatin;
        }

        return (
            isNarrow(character) &&
            LETTER.test(besideBlanks.before.at(index) ?? '') &&
            LETTER.test(besideBlanks.after.at(index) ?? '')
        );
    };

    const found = characters.findIndex(standsIn);
    const hit = characters.at(found);

    if (found === -1 || hit === undefined) {
        return undefined;
    }

    // A narrow blank joins words of any script; the other signs stand inside a Latin word.
    const letters = isNarrow(hit) ? LETTER : LATIN_LETTER;
    const belongs = (character: Character): boolean =>
        letters.test(character.value) ||
        DIGIT.test(character.value) ||
        isMark(character) ||
        isSign(character) ||
        (isNarrow(hit) && isNarrow(character));
    const outsideBefore = characters
        .slice(0, found)
        .reverse()
        .findIndex((character) => !belongs(character));
    const first = outsideBefore === -1 ? 0 : found - outsideBefore;
    const after = characters.findIndex((character, index) => index > found && !belongs(character));
    const end = after === -1 ? undefined : characters.at(after);

    return [characters.at(first)?.offset ?? 0, end?.offset ?? text.length];
}
