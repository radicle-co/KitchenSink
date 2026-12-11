/**
 * The ingredient Amount field reads and shows each bound in the format tag's own form (R2-KTD11, the ce-plan's
 * "Correction 2026-12-11"). The expected values are the signed table's cells, written before the code. The shared measure
 * reader, the add field and paste read free text with no region and are not changed: their suites pass with no edit.
 */
import { describe, expect, it } from 'vitest';

import { readAmountField, readLeadingMeasure, type AmountFieldReading } from '../leadingMeasure.js';
import { quantityInputValue } from '../props.js';

const amount = (value: number, via: 'locale' | 'measure' = 'locale'): AmountFieldReading => ({
    kind: 'amount',
    value,
    via,
});
const UNREADABLE: AmountFieldReading = { kind: 'unreadable' };
const NBSP = ' ';

describe('readAmountField by format tag: the R2-KTD11 table', () => {
    it.each([
        ['1,5', 'en-US', amount(1.5)],
        ['1.5', 'en-DE', amount(1.5)],
        ['1.234,5', 'en-DE', amount(1234.5)],
        ['1.234,5', 'en-US', UNREADABLE],
        ['1,234.5', 'en-US', amount(1234.5)],
        ['1,234.5', 'en-DE', UNREADABLE],
        ['1.234', 'en-DE', amount(1234)],
        ['1.234', 'en-US', amount(1.234)],
        ['1,234', 'en-US', amount(1234)],
        ['1,234', 'en-DE', amount(1.234)],
        ['1,234', 'en-ZA', amount(1.234)],
        [`1${NBSP}234,5`, 'en-ZA', amount(1234.5)],
        ['1 234,5', 'en-ZA', amount(1234.5)],
        ['1 234,5', 'en-US', UNREADABLE],
        ['1,23,456.5', 'en-IN', amount(123456.5)],
        ['1,23,456.5', 'en-US', UNREADABLE],
    ] as const)('reads %j under %s', (typed, tag, reading) => {
        expect(readAmountField(typed, tag)).toEqual(reading);
    });

    // All 36 cells of the signed R2-KTD11 table (9 inputs by 4 regions), each with its literal value.
    it.each([
        ['1,5', 'en-US', amount(1.5)],
        ['1,5', 'en-DE', amount(1.5)],
        ['1,5', 'en-ZA', amount(1.5)],
        ['1,5', 'en-IN', amount(1.5)],
        ['1.5', 'en-US', amount(1.5)],
        ['1.5', 'en-DE', amount(1.5)],
        ['1.5', 'en-ZA', amount(1.5)],
        ['1.5', 'en-IN', amount(1.5)],
        ['1.234,5', 'en-US', UNREADABLE],
        ['1.234,5', 'en-DE', amount(1234.5)],
        ['1.234,5', 'en-ZA', UNREADABLE],
        ['1.234,5', 'en-IN', UNREADABLE],
        ['1,234.5', 'en-US', amount(1234.5)],
        ['1,234.5', 'en-DE', UNREADABLE],
        ['1,234.5', 'en-ZA', UNREADABLE],
        ['1,234.5', 'en-IN', amount(1234.5)],
        ['1.234', 'en-US', amount(1.234)],
        ['1.234', 'en-DE', amount(1234)],
        ['1.234', 'en-ZA', amount(1.234)],
        ['1.234', 'en-IN', amount(1.234)],
        ['1,234', 'en-US', amount(1234)],
        ['1,234', 'en-DE', amount(1.234)],
        ['1,234', 'en-ZA', amount(1.234)],
        ['1,234', 'en-IN', amount(1234)],
        ['1\u00A0234,5', 'en-US', UNREADABLE],
        ['1\u00A0234,5', 'en-DE', UNREADABLE],
        ['1\u00A0234,5', 'en-ZA', amount(1234.5)],
        ['1\u00A0234,5', 'en-IN', UNREADABLE],
        ['1 234,5', 'en-US', UNREADABLE],
        ['1 234,5', 'en-DE', UNREADABLE],
        ['1 234,5', 'en-ZA', amount(1234.5)],
        ['1 234,5', 'en-IN', UNREADABLE],
        ['1,23,456.5', 'en-US', UNREADABLE],
        ['1,23,456.5', 'en-DE', UNREADABLE],
        ['1,23,456.5', 'en-ZA', UNREADABLE],
        ['1,23,456.5', 'en-IN', amount(123456.5)],
    ] as const)('table cell: reads %j under %s', (typed, tag, reading) => {
        expect(readAmountField(typed, tag)).toEqual(reading);
    });

    it.each([
        ['9'.repeat(400), 'en-US'],
        [`${'9'.repeat(400)},5`, 'en-DE'],
    ] as const)('answers a number too long to be finite as unreadable, never Infinity (%#)', (typed, tag) => {
        expect(readAmountField(typed, tag)).toEqual(UNREADABLE);
    });

    it.each([
        ['1 234.5', 'en-ZA'],
        ['1 234 567.25', 'en-FR'],
    ] as const)('refuses a grouped integer with a foreign decimal mark: %j under %s', (typed, tag) => {
        expect(readAmountField(typed, tag)).toEqual(UNREADABLE);
    });

    it('answers a refused plain number as unreadable and never hands it to the measure reader', () => {
        // The measure reader would read "1.234,5" as something under en-US; the locale reading is final.
        expect(readAmountField('1.234,5', 'en-US')).toEqual(UNREADABLE);
        expect(readAmountField('1,23,456.5', 'en-DE')).toEqual(UNREADABLE);
    });

    it('reads a trailing separator on the way to a decimal, and zero as no amount', () => {
        expect(readAmountField('1,', 'en-DE')).toEqual(amount(1));
        expect(readAmountField('1.', 'en-US')).toEqual(amount(1));
        expect(readAmountField('0', 'en-DE')).toEqual(UNREADABLE);
        expect(readAmountField('0,0', 'en-DE')).toEqual(UNREADABLE);
    });

    it('sends text that is not a plain number to the measure reader, as today, under any region', () => {
        expect(readAmountField('1 1/2', 'en-ZA')).toEqual(amount(1.5, 'measure'));
        expect(readAmountField('½', 'en-DE')).toEqual(amount(0.5, 'measure'));
        expect(readAmountField('1½', 'en-DE')).toEqual(amount(1.5, 'measure'));
        expect(readAmountField('٣', 'en-DE')).toEqual(amount(3, 'measure'));
        expect(readAmountField('2 cups', 'en-DE')).toEqual(UNREADABLE);
        expect(readAmountField('2-3', 'en-DE')).toEqual(UNREADABLE);
        expect(readAmountField('', 'en-DE')).toEqual({ kind: 'blank' });
    });

    it('takes the Android keyboard dot under en-DE as a decimal', () => {
        expect(readAmountField('1.5', 'en-DE')).toEqual(amount(1.5));
    });
});

describe('quantityInputValue shows the stored value in the format tag form', () => {
    it.each([
        [1.5, 'en-US', '1.5'],
        [1.5, 'en-DE', '1,5'],
        [1234, 'en-DE', '1234'],
        [1234, 'en-US', '1234'],
        [1234.5, 'en-DE', '1234,5'],
        [0.333, 'en-DE', '0,333'],
    ] as const)('shows %s under %s as %s', (value, tag, shown) => {
        expect(quantityInputValue(value, tag)).toBe(shown);
    });

    it('shows nothing for no amount', () => {
        expect(quantityInputValue(undefined, 'en-DE')).toBe('');
        expect(quantityInputValue(Number.NaN, 'en-DE')).toBe('');
    });

    it('reads back as the stored value: the cook never sees one number and saves another', () => {
        for (const tag of ['en-US', 'en-DE', 'en-ZA', 'en-IN', 'en-GB'] as const) {
            for (const value of [1, 1.5, 0.25, 1234, 1234.5, 12345.678, 0.001]) {
                expect(readAmountField(quantityInputValue(value, tag), tag), `${tag} ${String(value)}`).toEqual(
                    amount(value),
                );
            }
        }
    });
});

describe('the add field and paste read free text with no region', () => {
    it('reads "1,234 g flour" as 1234 g and "1,5 kg" as 1.5 kg, whatever the region', () => {
        expect(readLeadingMeasure('1,234 g flour').quantity).toEqual({ kind: 'exact', value: 1234 });
        expect(readLeadingMeasure('1,5 kg flour').quantity).toEqual({ kind: 'exact', value: 1.5 });
    });
});
