/**
 * The text of the generated look-alike module of format 1. For the generator and its test.
 */
import { createHash } from 'node:crypto';

import { literalOf, parseConfusables, type ConfusablesMap } from '@kitchensink/difference-check/parse-confusables';

import { isInRanges } from '../codePointRanges.js';
import { codePointsOf, DATA_PACKAGE, flatten, headerOf, type UnicodeData } from '../unicode17/renderTables.js';
import { deriveGapSigns, deriveLookAlikes, type LookAlikeSource } from './deriveLookAlikes.js';

/** The facts the look-alike rules read, from the loaded data. */
export function lookAlikeSourceOf(data: UnicodeData, confusables: ConfusablesMap): LookAlikeSource {
    const mark = flatten(data.mark);
    const letters = codePointsOf(data.letter);
    const scripts = Array.from(data.script, ([name, ranges]) => ({ name, ranges: flatten(ranges) }));

    return {
        letters,
        isMark: (codePoint) => isInRanges(mark, codePoint),
        scriptOf: (codePoint) => scripts.find(({ ranges }) => isInRanges(ranges, codePoint))?.name ?? 'Unknown',
        lowercase: data.lowercase,
        uppercase: data.uppercase,
        nameOf: (codePoint) => data.names.get(codePoint),
        confusables: new Map(Object.entries(confusables)),
    };
}

/**
 * The source of the look-alike table and the gap signs, which are rules of format 1.
 *
 * @param data - From the pinned package.
 * @param confusablesText - The contents of `confusables.txt`.
 * @returns The text of `lookAlikes.generated.ts`.
 */
export function renderLookAlikes(data: UnicodeData, confusablesText: string): string {
    const source = lookAlikeSourceOf(data, parseConfusables(confusablesText));
    const { rows } = deriveLookAlikes(source);
    const lines = Array.from(rows)
        .sort(([left], [right]) => (left.codePointAt(0) ?? 0) - (right.codePointAt(0) ?? 0))
        .map(([letter, target]) => `    ${literalOf(letter)}: '${target}',`);
    const sha256 = createHash('sha256').update(confusablesText).digest('hex');

    return [
        headerOf(`${DATA_PACKAGE} and \`confusables.txt\` (SHA-256 ${sha256})`, '`../unicode17/unicodeLicense.txt`'),
        '/** A letter to the Latin letters it looks like. */',
        'export const LOOK_ALIKES: Readonly<Record<string, string>> = {',
        ...lines,
        '};',
        '',
        '/** The signs that count as a space. */',
        'export const GAP_SIGNS: readonly string[] = [',
        ...deriveGapSigns(source).map((sign) => `    ${literalOf(sign)},`),
        '];',
        '',
    ].join('\n');
}
