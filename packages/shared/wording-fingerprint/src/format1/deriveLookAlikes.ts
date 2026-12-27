/**
 * The rules of format 1 that derive the look-alike table and the gap signs from Unicode's data. For the generator.
 */
import { lowerCodePointOf, oneSpellingOf } from './spellingRules.js';

/** The facts about Unicode 17.0.0 that the look-alike rules read. */
export interface LookAlikeSource {
    /** Every code point of General_Category Letter. */
    readonly letters: Iterable<number>;
    readonly isMark: (codePoint: number) => boolean;
    /** The Script property. */
    readonly scriptOf: (codePoint: number) => string;
    /** Simple_Case_Mapping, to lower case. */
    readonly lowercase: ReadonlyMap<number, number>;
    /** Simple_Case_Mapping, to upper case. */
    readonly uppercase: ReadonlyMap<number, number>;
    readonly nameOf: (codePoint: number) => string | undefined;
    /** Unicode's confusables file. */
    readonly confusables: ReadonlyMap<string, string>;
}

export interface LookAlikes {
    /** A letter to the Latin letters it looks like, `i` and `1` written `l` and `0` written `o`. */
    readonly rows: ReadonlyMap<string, string>;
    /** Letters that lost their row, because another letter of their script keeps the same target. */
    readonly dropped: readonly string[];
}

/** The Hangul fillers. They show as a blank, so they count as a space. */
const HANGUL_FILLERS = ['\u115f', '\u1160', '\u3164', '\uffa0'];

/** The scripts whose signs that look like an apostrophe split a word as an apostrophe does. */
const APOSTROPHE_SCRIPTS: ReadonlySet<string> = new Set(['Common', 'Inherited', 'Latin', 'Greek']);

/**
 * The name of a Latin small letter that is a plain letter with something added. Unicode's confusables file has no line
 * for many of these, so the name says which letter they look like.
 */
const NAMED_LETTER = /^LATIN SMALL LETTER (?:DOTLESS |LONG )?([A-Z])(?: WITH |$)/;

/**
 * The Latin letters that a letter looks like by the confusables file alone.
 *
 * @returns The letters, or `undefined` when the file gives no such look.
 */
function ownLookOf(source: LookAlikeSource, letters: ReadonlySet<number>, codePoint: number): string | undefined {
    const target = source.confusables.get(String.fromCodePoint(codePoint));

    if (target === undefined || !letters.has(codePoint)) {
        return undefined;
    }

    const isLatin = source.scriptOf(codePoint) === 'Latin';
    // A Latin letter may carry a mark in its target, and may look like several letters.
    const bare = isLatin
        ? Array.from(target.normalize('NFD'))
              .filter((character) => !source.isMark(character.codePointAt(0) ?? 0))
              .join('')
        : target;

    if (bare === 'rn') {
        return 'm';
    }

    const oneOrMore = isLatin ? /^[A-Za-z]+$/ : /^[A-Za-z]$/;

    return oneOrMore.test(bare) ? oneSpellingOf(bare.toLowerCase()) : undefined;
}

function namedLookOf(source: LookAlikeSource, codePoint: number): string | undefined {
    if (source.scriptOf(codePoint) !== 'Latin') {
        return undefined;
    }

    const letter = NAMED_LETTER.exec(source.nameOf(codePoint) ?? '')?.[1];

    return letter === undefined ? undefined : oneSpellingOf(letter.toLowerCase());
}

interface Candidate {
    readonly codePoint: number;
    readonly target: string;
    readonly script: string;
    /** 0: its own look and its capital's look agree. 1: only the capital has one. 2: any other. */
    readonly rank: number;
}

function rankOf(own: string | undefined, ofCapital: string | undefined): number {
    if (own === undefined) {
        return 1;
    }

    return own === ofCapital ? 0 : 2;
}

/** A letter that the table can hold, or `undefined` for one that lower-casing or NFKD changes or that looks like none. */
function candidateOf(source: LookAlikeSource, letters: ReadonlySet<number>, codePoint: number): Candidate | undefined {
    if (
        codePoint < 0x80 ||
        lowerCodePointOf(source.lowercase, codePoint) !== codePoint ||
        String.fromCodePoint(codePoint).normalize('NFKD') !== String.fromCodePoint(codePoint)
    ) {
        return undefined;
    }

    const capital = source.uppercase.get(codePoint);
    const own = ownLookOf(source, letters, codePoint);
    const ofCapital = capital === undefined ? undefined : ownLookOf(source, letters, capital);
    const target = own ?? ofCapital ?? namedLookOf(source, codePoint);

    return target === undefined
        ? undefined
        : { codePoint, target, script: source.scriptOf(codePoint), rank: rankOf(own, ofCapital) };
}

function byPreference(left: Candidate, right: Candidate): number {
    return left.rank - right.rank || left.codePoint - right.codePoint;
}

/** Outside Latin, one letter of a script keeps each target: the others lose their row. */
function oneForEachTarget(candidates: readonly Candidate[]): { kept: Candidate[]; dropped: Candidate[] } {
    const groups = new Map<string, Candidate[]>();

    for (const candidate of candidates) {
        const key = `${candidate.script}:${candidate.target}`;

        groups.set(key, [...(groups.get(key) ?? []), candidate]);
    }

    const kept: Candidate[] = [];
    const dropped: Candidate[] = [];

    for (const group of groups.values()) {
        group.sort(byPreference);
        kept.push(...group.slice(0, 1));
        dropped.push(...group.slice(1));
    }

    return { kept, dropped };
}

/**
 * The look-alike table: a row for each letter outside ASCII that lower-casing and NFKD leave unchanged and that looks
 * like Latin letters. Outside Latin, one letter of a script keeps each target.
 *
 * @param source - The facts about Unicode.
 * @returns The rows and the letters that lost theirs.
 */
export function deriveLookAlikes(source: LookAlikeSource): LookAlikes {
    const letters = new Set(source.letters);
    const candidates = Array.from(letters, (codePoint) => candidateOf(source, letters, codePoint)).filter(
        (candidate) => candidate !== undefined,
    );
    const latin = candidates.filter((candidate) => candidate.script === 'Latin');
    const { kept, dropped } = oneForEachTarget(candidates.filter((candidate) => candidate.script !== 'Latin'));

    return {
        rows: new Map(
            [...latin, ...kept].map((candidate) => [String.fromCodePoint(candidate.codePoint), candidate.target]),
        ),
        dropped: dropped.map((candidate) => String.fromCodePoint(candidate.codePoint)),
    };
}

/**
 * The signs that count as a space: the apostrophe, the Hangul fillers, each sign that the confusables file maps to the
 * apostrophe in one of {@link APOSTROPHE_SCRIPTS}, and each capital whose small letter is such a sign.
 *
 * @param source - The facts about Unicode.
 * @returns The signs, in code point order.
 */
export function deriveGapSigns(source: LookAlikeSource): readonly string[] {
    const signs = new Set(["'", ...HANGUL_FILLERS]);

    for (const [sign, target] of source.confusables) {
        if (target === "'" && APOSTROPHE_SCRIPTS.has(source.scriptOf(sign.codePointAt(0) ?? 0))) {
            signs.add(sign);
        }
    }

    for (const [capital, small] of source.lowercase) {
        if (signs.has(String.fromCodePoint(small))) {
            signs.add(String.fromCodePoint(capital));
        }
    }

    return Array.from(signs).sort((left, right) => (left.codePointAt(0) ?? 0) - (right.codePointAt(0) ?? 0));
}
