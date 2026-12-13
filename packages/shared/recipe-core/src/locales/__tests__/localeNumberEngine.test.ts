/**
 * The parser reads a region's marks from `Intl.NumberFormat(...).format` alone. Hermes on iOS has no
 * `NumberFormat.prototype.formatToParts`: the first device run of `recipes/decimalInput` under en-DE crashed the app
 * with "undefined is not a function" at the Amount field, which Node (that has it) could never show. So these rows run
 * with `formatToParts` taken away and the module read afresh (it keeps a per-tag cache).
 */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

const original = Object.getOwnPropertyDescriptor(Intl.NumberFormat.prototype, 'formatToParts');

beforeEach(() => {
    vi.resetModules();
    Object.defineProperty(Intl.NumberFormat.prototype, 'formatToParts', { value: undefined, configurable: true });
});

afterEach(() => {
    if (original !== undefined) {
        Object.defineProperty(Intl.NumberFormat.prototype, 'formatToParts', original);
    }
});

describe('localeNumber with no formatToParts (Hermes on iOS)', () => {
    it.each([
        ['1,5', 'en-US', 1.5],
        ['1.234', 'en-DE', 1234],
        ['1.234,5', 'en-DE', 1234.5],
        ['1\u00A0234,5', 'en-ZA', 1234.5],
        ['1,23,456.5', 'en-IN', 123456.5],
        ['1\u2019234.5', 'en-CH', 1234.5],
    ] as const)('reads %j under %s as %s', async (text, tag, value) => {
        const { parseLocaleNumber } = await import('../localeNumber.js');

        expect(parseLocaleNumber(text, tag)).toEqual({ kind: 'number', value });
    });

    it('still refuses the foreign form', async () => {
        const { parseLocaleNumber } = await import('../localeNumber.js');

        expect(parseLocaleNumber('1,234.5', 'en-DE')).toEqual({ kind: 'refused' });
        expect(parseLocaleNumber('1 234.5', 'en-ZA')).toEqual({ kind: 'refused' });
    });

    it('shows a number with no group mark and the region’s decimal mark', async () => {
        const { formatEditableNumber } = await import('../localeNumber.js');

        expect(formatEditableNumber(1234.5, 'en-DE')).toBe('1234,5');
    });
});
