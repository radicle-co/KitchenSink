/**
 * The text of the generated module of the characters that can stand in for a letter, from Unicode's security data
 * (UTS #39) and names. For the generator and its test.
 */
import { createHash } from 'node:crypto';

import { literalOf, parseConfusables } from '@kitchensink/difference-check/parse-confusables';

import { isInRanges } from '../codePointRanges.js';
import {
    codePointsOf,
    DATA_PACKAGE,
    flatten,
    headerOf,
    renderNumbers,
    type Range,
    type UnicodeData,
} from './renderTables.js';

/** A data line of `IdentifierType.txt`: `0041..005A    ; Recommended  # comment`. */
const TYPE_LINE = /^([0-9A-F.]+) *;([^#]+)#/;

/** A letter of these types is one of a living alphabet, or one that the wording check reads as what it shows. */
const LIVING: ReadonlySet<string> = new Set(['Recommended', 'Inclusion', 'Uncommon_Use', 'Limited_Use', 'Not_NFKC']);

/** A boxed or circled Latin letter, or a regional indicator, by its name. */
const BOXED_NAME =
    /^(?:(?:CROSSED )?(?:NEGATIVE )?(?:SQUARED|CIRCLED) (?:ITALIC )?LATIN .*LETTER|REGIONAL INDICATOR SYMBOL LETTER)/;

/** The identifier types of each listed code point. */
function identifierTypesOf(text: string): Map<number, readonly string[]> {
    const types = new Map<number, readonly string[]>();

    for (const line of text.split('\n')) {
        const match = TYPE_LINE.exec(line);

        if (match === null) {
            continue;
        }

        const [, range, list] = match;
        const [first, last = first] = range.split('..');
        const names = list.trim().split(' ');
        const start = Number.parseInt(first, 16);
        const end = Number.parseInt(last, 16);

        for (let codePoint = start; codePoint <= end; codePoint += 1) {
            types.set(codePoint, names);
        }
    }

    return types;
}

/** Sorted code points as inclusive ranges. */
function rangesOf(codePoints: readonly number[]): Range[] {
    const ranges: [number, number][] = [];

    for (const codePoint of codePoints) {
        const open = ranges.at(-1);

        if (open !== undefined && open[1] === codePoint - 1) {
            open[1] = codePoint;
        } else {
            ranges.push([codePoint, codePoint]);
        }
    }

    return ranges;
}

/** The letters and decimal digits that the confusables file reads as one thing: each group of two or more. */
function twinClassesOf(data: UnicodeData, confusables: Readonly<Record<string, string>>): string[] {
    const written = [flatten(data.letter), flatten(data.decimalNumber)];
    const isWritten = (character: string): boolean =>
        Array.from(character).length === 1 &&
        written.some((ranges) => isInRanges(ranges, character.codePointAt(0) ?? 0));
    const classes = new Map<string, Set<string>>();

    for (const [source, target] of Object.entries(confusables)) {
        const members = classes.get(target) ?? new Set([target].filter(isWritten));

        if (isWritten(source)) {
            members.add(source);
        }

        classes.set(target, members);
    }

    return Array.from(classes.values())
        .filter((members) => members.size > 1)
        .map((members) => {
            const ordered = Array.from(members);

            ordered.sort((left, right) => (left.codePointAt(0) ?? 0) - (right.codePointAt(0) ?? 0));

            return ordered.join('');
        });
}

/**
 * The source of the module of the stand-in characters.
 *
 * @param data - From the pinned package.
 * @param confusablesText - The contents of `confusables.txt`.
 * @param identifierTypeText - The contents of `IdentifierType.txt`.
 * @returns The text of `standIns.generated.ts`.
 */
export function renderStandIns(data: UnicodeData, confusablesText: string, identifierTypeText: string): string {
    const confusables = parseConfusables(confusablesText);
    const types = identifierTypesOf(identifierTypeText);
    const latin = flatten(data.script.get('Latin') ?? []);
    const signs = [...codePointsOf(data.punctuation), ...codePointsOf(data.symbol)];

    signs.sort((left, right) => left - right);

    const standInLetters = codePointsOf(data.letter).filter((codePoint) => {
        const names = types.get(codePoint) ?? [];

        return (
            isInRanges(latin, codePoint) &&
            (names.includes('Technical') || names.includes('Obsolete')) &&
            !names.some((name) => LIVING.has(name))
        );
    });
    const standInSigns = signs.filter((codePoint) => {
        const sign = String.fromCodePoint(codePoint);

        return sign.normalize('NFKC') === sign && /^[A-Za-z]+$/.test(confusables[sign] ?? '');
    });
    const boxed = Array.from(data.names)
        .filter(([, name]) => BOXED_NAME.test(name))
        .map(([codePoint]) => codePoint);

    boxed.sort((left, right) => left - right);

    const sha256Of = (text: string): string => createHash('sha256').update(text).digest('hex');

    return [
        headerOf(
            `${DATA_PACKAGE}, \`confusables.txt\` (SHA-256 ${sha256Of(confusablesText)}) and \`IdentifierType.txt\` (SHA-256 ${sha256Of(identifierTypeText)})`,
        ),
        '/** Latin letters of no living alphabet, such as small capitals. */',
        renderNumbers('STAND_IN_LETTERS', flatten(rangesOf(standInLetters))),
        '/** Signs and punctuation marks that look like Latin letters A to Z. */',
        renderNumbers('STAND_IN_SIGNS', flatten(rangesOf(standInSigns))),
        '/** Boxed and circled Latin letters, and the regional indicators. */',
        renderNumbers('BOXED_LATIN', flatten(rangesOf(boxed))),
        '/** Letters and digits that look alike, one string for each group. */',
        'export const TWIN_CLASSES: readonly string[] = [',
        ...twinClassesOf(data, confusables).map((members) => `    ${literalOf(members)},`),
        '];',
        '',
    ].join('\n');
}
