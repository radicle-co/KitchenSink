// @vitest-environment node
/**
 * The committed tables of Unicode 17.0.0: the data file is the pinned one, a regeneration gives no diff (so a changed
 * byte in a generated module fails), and each class equals the engine's own, which is the only check of the pinned
 * package that does not come from it.
 */
import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';

import { describe, expect, it } from 'vitest';

import { loadUnicodeData } from '../../../scripts/loadUnicodeData.js';
import { EVERY_CHARACTER } from '../../__fixtures__/everyCharacter.js';
import { rangeIndexOf } from '../../codePointRanges.js';
import { byCodeUnit } from '../byCodeUnit.js';
import {
    DECIMAL_NUMBER,
    DEFAULT_IGNORABLE,
    LETTER,
    LOWERCASE,
    MARK,
    NUMBER,
    REMOVED_CONTROL,
    UNASSIGNED,
} from '../classes.generated.js';
import { renderTables } from '../renderTables.js';
import { CYRILLIC, GREEK, LATIN, SCRIPT_SET_OF_RANGE, SCRIPT_SET_RANGES, SCRIPT_SETS } from '../scripts.generated.js';

const CONFUSABLES_SHA256 = '091c7f82fc39ef208faf8f94d29c244de99254675e09de163160c810d13ef22a';

const fileOf = (name: string): string => readFileSync(new URL(`../${name}`, import.meta.url), 'utf8');

/** A test of the engine itself needs the engine to hold the same Unicode version. */
const onUnicode17 = process.versions.unicode?.startsWith('17.') === true;
/** CI must run the check. */
const inCi = process.env['CI'] !== undefined;

if (!onUnicode17 && !inCi) {
    console.warn(
        `Skipped: this Node holds Unicode ${process.versions.unicode ?? 'unknown'}, and the tables hold 17.0.`,
    );
}

/** One string of all of them, so that a match gives a range. */
const ALL_OF_UNICODE = EVERY_CHARACTER.join('');

/** The code points that a pattern matches. */
function matchedBy(pattern: RegExp): number[] {
    return Array.from(ALL_OF_UNICODE.matchAll(pattern), (match) => match[0].codePointAt(0) ?? 0);
}

/** The code points that flat ranges hold, the surrogates left out. */
function heldBy(ranges: readonly number[]): number[] {
    const held: number[] = [];

    for (let index = 0; index < ranges.length; index += 2) {
        for (let codePoint = ranges[index] ?? 0; codePoint <= (ranges[index + 1] ?? -1); codePoint += 1) {
            if (codePoint < 0xd800 || codePoint > 0xdfff) {
                held.push(codePoint);
            }
        }
    }

    return held;
}

describe('the vendored confusables file', () => {
    it('is the pinned Unicode 17.0.0 file', () => {
        const text = fileOf('confusables.txt');

        expect(createHash('sha256').update(text).digest('hex')).toBe(CONFUSABLES_SHA256);
        expect(text).toContain('# Version: 17.0.0');
    });
});

describe('the generator', () => {
    it('refuses a range of digits that is not whole blocks of ten', async () => {
        const data = await loadUnicodeData();

        expect(() => renderTables({ ...data, decimalNumber: [[0x30, 0x38]] })).toThrow(
            'The digits from 30 are not whole blocks of ten.',
        );
    }, 60_000);
});

describe('the generated modules', () => {
    it('name the version of the data package that is declared', () => {
        const { devDependencies } = JSON.parse(
            readFileSync(new URL('../../../package.json', import.meta.url), 'utf8'),
        ) as { devDependencies: Record<string, string> };

        expect(fileOf('classes.generated.ts')).toContain(
            `@unicode/unicode-17.0.0 ${devDependencies['@unicode/unicode-17.0.0']}.`,
        );
    });

    it('are what the generator renders from the file and the pinned package', async () => {
        const rendered = renderTables(await loadUnicodeData());

        expect(Object.keys(rendered).sort(byCodeUnit)).toEqual(['classes.generated.ts', 'scripts.generated.ts']);

        for (const [name, source] of Object.entries(rendered)) {
            expect(fileOf(name), name).toBe(source);
        }
    }, 60_000);
});

describe.skipIf(!onUnicode17 && !inCi)("each generated class equals the engine's", () => {
    it('runs on an engine with Unicode 17', () => {
        expect(process.versions.unicode).toMatch(/^17\./);
    });

    it.each([
        ['Letter', LETTER, /\p{L}/gu],
        ['Mark', MARK, /\p{M}/gu],
        ['Number', NUMBER, /\p{N}/gu],
        ['Decimal_Number', DECIMAL_NUMBER, /\p{Nd}/gu],
        ['Unassigned', UNASSIGNED, /\p{Cn}/gu],
        ['Default_Ignorable_Code_Point', DEFAULT_IGNORABLE, /\p{DI}/gu],
        ['Control without White_Space', REMOVED_CONTROL, /(?!\p{White_Space})\p{Cc}/gu],
        ['Latin', LATIN, /\p{sc=Latin}/gu],
        ['Greek', GREEK, /\p{sc=Greek}/gu],
        ['Cyrillic', CYRILLIC, /\p{sc=Cyrillic}/gu],
    ])('%s', (_name, ranges, pattern) => {
        expect(heldBy(ranges)).toEqual(matchedBy(pattern));
    });

    it('LOWERCASE, but the capital I with a dot, which the engine lowers to two code points', () => {
        const pairs = new Map<number, number>();

        for (let index = 0; index < LOWERCASE.length; index += 2) {
            pairs.set(LOWERCASE[index] ?? 0, LOWERCASE[index + 1] ?? 0);
        }

        const differ = Array.from(ALL_OF_UNICODE, (character) => character.codePointAt(0) ?? 0).filter(
            (codePoint) =>
                String.fromCodePoint(codePoint).toLowerCase() !==
                String.fromCodePoint(pairs.get(codePoint) ?? codePoint),
        );

        expect(differ).toEqual([0x130]);
    });

    it('Script_Extensions, for every script', () => {
        const scripts = new Set(SCRIPT_SETS.flat());

        expect(scripts.size).toBeGreaterThan(150);

        for (const script of scripts) {
            const held = SCRIPT_SET_OF_RANGE.flatMap((set, range) =>
                (SCRIPT_SETS[set]?.includes(script) ?? false)
                    ? heldBy(SCRIPT_SET_RANGES.slice(range * 2, range * 2 + 2))
                    : [],
            );

            expect(held, script).toEqual(matchedBy(new RegExp(`\\p{scx=${script}}`, 'gu')));
        }
    }, 120_000);

    it('finds each range by its own first and last code point', () => {
        for (let range = 0; range < SCRIPT_SET_OF_RANGE.length; range += 1) {
            expect(rangeIndexOf(SCRIPT_SET_RANGES, SCRIPT_SET_RANGES[range * 2] ?? -1)).toBe(range);
        }
    });
});
