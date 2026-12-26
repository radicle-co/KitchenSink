import type { ConfusablesMap } from '@kitchensink/difference-check/parse-confusables';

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
    readonly confusables: ConfusablesMap;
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

/** A digit, a lower-case L or a capital I can each look like another: one spelling for each pair. */
function looksClass(text: string): string {
    return text.toLowerCase().replace(/[i1]/g, 'l').replace(/0/g, 'o');
}

/** Lower case as the comparison reads it: the simple mapping, and the final sigma as the sigma. */
function lowerOf(source: LookAlikeSource, codePoint: number): number {
    return codePoint === 0x3c2 ? 0x3c3 : (source.lowercase.get(codePoint) ?? codePoint);
}

/**
 * The Latin letters that a letter looks like by the confusables file alone.
 *
 * @returns The letters, or `undefined` when the file gives no such look.
 */
function ownLookOf(source: LookAlikeSource, letters: ReadonlySet<number>, codePoint: number): string | undefined {
    const target = source.confusables[String.fromCodePoint(codePoint)];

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

    return (isLatin ? /^[A-Za-z]+$/ : /^[A-Za-z]$/).test(bare) ? looksClass(bare) : undefined;
}

function namedLookOf(source: LookAlikeSource, codePoint: number): string | undefined {
    if (source.scriptOf(codePoint) !== 'Latin') {
        return undefined;
    }

    const letter = NAMED_LETTER.exec(source.nameOf(codePoint) ?? '')?.[1];

    return letter === undefined ? undefined : looksClass(letter);
}

interface Candidate {
    readonly codePoint: number;
    readonly target: string;
    /** 0: its own look and its capital's look agree. 1: only the capital has one. 2: any other. */
    readonly rank: number;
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
    const rows = new Map<string, string>();
    const byScriptAndTarget = new Map<string, Candidate[]>();

    for (const codePoint of letters) {
        const character = String.fromCodePoint(codePoint);

        if (codePoint < 0x80 || lowerOf(source, codePoint) !== codePoint || character.normalize('NFKD') !== character) {
            continue;
        }

        const capital = source.uppercase.get(codePoint);
        const own = ownLookOf(source, letters, codePoint);
        const ofCapital = capital === undefined ? undefined : ownLookOf(source, letters, capital);
        const target = own ?? ofCapital ?? namedLookOf(source, codePoint);

        if (target === undefined) {
            continue;
        }

        const script = source.scriptOf(codePoint);

        if (script === 'Latin') {
            rows.set(character, target);
            continue;
        }

        const key = `${script}:${target}`;
        const rank = own !== undefined && own === ofCapital ? 0 : own === undefined ? 1 : 2;
        const group = byScriptAndTarget.get(key) ?? [];

        group.push({ codePoint, target, rank });
        byScriptAndTarget.set(key, group);
    }

    const dropped: string[] = [];

    for (const group of byScriptAndTarget.values()) {
        const [kept, ...rest] = group.sort((left, right) => left.rank - right.rank || left.codePoint - right.codePoint);

        if (kept !== undefined) {
            rows.set(String.fromCodePoint(kept.codePoint), kept.target);
        }

        dropped.push(...rest.map((candidate) => String.fromCodePoint(candidate.codePoint)));
    }

    return { rows, dropped };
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

    for (const [sign, target] of Object.entries(source.confusables)) {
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
