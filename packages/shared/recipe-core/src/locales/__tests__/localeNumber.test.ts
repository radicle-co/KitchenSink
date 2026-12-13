/**
 * Expected values come from the table in the ce-plan's R2-KTD11 (signed 2026-12-08), written before the parser. A cell
 * is the stored number, or `null` for refused. The K1 rule: a mark followed by one or two final digits is the decimal in
 * every region; three final digits take the region's own reading.
 */
import { describe, expect, it } from 'vitest';

import { formatEditableNumber, formatLocaleNumber, parseLocaleNumber } from '../localeNumber.js';

const NBSP = ' ';
const NNBSP = ' ';

/** [input, en-US, en-DE, en-ZA, en-IN] */
const TABLE: readonly (readonly [string, number | null, number | null, number | null, number | null])[] = [
    ['1,5', 1.5, 1.5, 1.5, 1.5],
    ['1.5', 1.5, 1.5, 1.5, 1.5],
    ['1.234,5', null, 1234.5, null, null],
    ['1,234.5', 1234.5, null, null, 1234.5],
    ['1.234', 1.234, 1234, 1.234, 1.234],
    ['1,234', 1234, 1.234, 1.234, 1234],
    [`1${NBSP}234,5`, null, null, 1234.5, null],
    ['1 234,5', null, null, 1234.5, null],
    ['1,23,456.5', null, null, null, 123456.5],
];
const TAGS = ['en-US', 'en-DE', 'en-ZA', 'en-IN'] as const;

describe('parseLocaleNumber: the R2-KTD11 table, cell by cell', () => {
    for (const [input, ...cells] of TABLE) {
        it.each(TAGS.map((tag, index) => [tag, cells[index]] as const))(
            `reads ${JSON.stringify(input)} under %s as %s`,
            (tag, expected) => {
                expect(parseLocaleNumber(input, tag)).toEqual(
                    expected === null ? { kind: 'refused' } : { kind: 'number', value: expected },
                );
            },
        );
    }
});

describe('parseLocaleNumber: beyond the table', () => {
    it.each([
        ['42', 'en-US', 42],
        ['0.5', 'en-DE', 0.5],
        ['.5', 'en-US', 0.5],
        ['1.2345', 'en-US', 1.2345],
        ['1,234,567', 'en-US', 1234567],
        ['1.234.567', 'en-DE', 1234567],
        ['12,34,567', 'en-IN', 1234567],
        [`1${NNBSP}234,5`, 'en-ZA', 1234.5],
        [`  1,5 `, 'en-DE', 1.5],
        ['0', 'en-US', 0],
    ] as const)('reads %j under %s as %s', (input, tag, value) => {
        expect(parseLocaleNumber(input, tag)).toEqual({ kind: 'number', value });
    });

    it.each([
        ['', 'en-US'],
        ['   ', 'en-US'],
        [',', 'en-US'],
        ['abc', 'en-US'],
        ['1/2', 'en-US'],
        ['-1', 'en-US'],
        ['1,,5', 'en-US'],
        ['1.2.3', 'en-US'],
        ['1.2345', 'en-DE'],
        ['1234,567', 'en-US'],
        ['1,2345', 'en-US'],
        ['1,234,56', 'en-US'],
        ['1 5', 'en-US'],
        ['12,345,67', 'en-IN'],
        ['1,234,567', 'en-IN'],
    ] as const)('refuses %j under %s', (input, tag) => {
        expect(parseLocaleNumber(input, tag)).toEqual({ kind: 'refused' });
    });

    it('takes the Android keyboard dot as a decimal under en-DE (K1, K2)', () => {
        expect(parseLocaleNumber('1.5', 'en-DE')).toEqual({ kind: 'number', value: 1.5 });
    });
});

describe('a grouped integer ends with the region’s own decimal mark (R2-KTD11)', () => {
    it.each([
        ['1 234.5', 'en-ZA'],
        ['1 234 567.25', 'en-FR'],
        ['1\u2019234,5', 'en-CH'],
        ['1,234,567,5', 'en-US'],
    ] as const)('refuses %j under %s', (input, tag) => {
        expect(parseLocaleNumber(input, tag)).toEqual({ kind: 'refused' });
    });

    it.each([
        ['1 234,5', 'en-ZA', 1234.5],
        ['1 234 567,25', 'en-FR', 1234567.25],
        ['1\u2019234.5', 'en-CH', 1234.5],
    ] as const)('reads %j under %s as %s', (input, tag, value) => {
        expect(parseLocaleNumber(input, tag)).toEqual({ kind: 'number', value });
    });
});

describe('a number too long to be finite is refused, never Infinity', () => {
    it.each([
        ['9'.repeat(400), 'en-US'],
        [`${'9'.repeat(400)},5`, 'en-DE'],
        [`${'9'.repeat(400)}.5`, 'en-US'],
        [`1${',999'.repeat(110)}`, 'en-US'],
    ] as const)('refuses a %s-long text under %s', (input, tag) => {
        expect(parseLocaleNumber(input, tag)).toEqual({ kind: 'refused' });
    });
});

describe('formatEditableNumber: what an editable field shows', () => {
    it.each([
        [1500, 'en-US', '1500'],
        [1500, 'en-DE', '1500'],
        [1234.5, 'en-DE', '1234,5'],
        [1234.5, 'en-US', '1234.5'],
        [1234.5, 'en-ZA', '1234,5'],
        [0.25, 'en-DE', '0,25'],
    ] as const)('shows %s under %s as %s, with no group mark', (value, tag, expected) => {
        expect(formatEditableNumber(value, tag)).toBe(expected);
    });

    it('is safe to backspace: one deleted digit never changes the order of magnitude', () => {
        const shown = formatEditableNumber(1500, 'en-US');

        expect(parseLocaleNumber(shown.slice(0, -1), 'en-US')).toEqual({ kind: 'number', value: 150 });
    });

    it('parses back what it shows, in every region of the table and a spread of values', () => {
        for (const tag of ['en-US', 'en-DE', 'en-ZA', 'en-IN', 'en-GB', 'en-FR', 'en-CH', 'en-001'] as const) {
            for (const value of [0, 1, 1.5, 0.25, 1.234, 1234, 1234.5, 12345.678, 1234567.891, 0.001, 999999.999]) {
                expect(parseLocaleNumber(formatEditableNumber(value, tag), tag), `${tag} ${String(value)}`).toEqual({
                    kind: 'number',
                    value,
                });
            }
        }
    });
});

describe('formatLocaleNumber', () => {
    it.each([
        [1.5, 'en-US', '1.5'],
        [1.5, 'en-DE', '1,5'],
        [1234.5, 'en-DE', '1.234,5'],
        [1234.5, 'en-US', '1,234.5'],
        [1234567, 'en-IN', '12,34,567'],
        [0.333, 'en-GB', '0.333'],
    ] as const)('shows %s under %s as %s', (value, tag, expected) => {
        expect(formatLocaleNumber(value, tag)).toBe(expected);
    });

    it('parses back what it shows, for every region in the table and a spread of values', () => {
        for (const tag of ['en-US', 'en-DE', 'en-ZA', 'en-IN', 'en-GB', 'en-FR', 'en-CH', 'en-001'] as const) {
            for (const value of [
                0, 1, 1.5, 0.25, 0.125, 1.234, 1234, 1234.5, 12345.678, 1234567.891, 0.001, 999999.999,
            ]) {
                expect(parseLocaleNumber(formatLocaleNumber(value, tag), tag), `${tag} ${String(value)}`).toEqual({
                    kind: 'number',
                    value,
                });
            }
        }
    });
});
