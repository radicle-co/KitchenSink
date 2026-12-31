/**
 * The one public ingredient line: what it keeps and what it drops.
 */
import { describe, expect, it } from 'vitest';

import { publicLineSchema } from '../publicLine.js';

const line = {
    name: 'flour',
    quantity: { kind: 'exact', value: 2 },
    unit: 'cup',
    displayText: 'plain flour',
    note: 'for dusting',
    preparation: 'sifted',
};

describe('publicLineSchema', () => {
    it('has exactly the six fields, so no other can be stored or sent', () => {
        expect(new Set(Object.keys(publicLineSchema.shape))).toStrictEqual(
            new Set(['name', 'quantity', 'unit', 'displayText', 'note', 'preparation']),
        );
    });

    it('keeps the six fields', () => {
        expect(publicLineSchema.parse(line)).toStrictEqual(line);
    });

    it('takes a line without a name: the amount stays', () => {
        expect(publicLineSchema.parse({ quantity: line.quantity })).toStrictEqual({ quantity: line.quantity });
    });

    it('drops the source line, the group label and every other field', () => {
        const full = { ...line, sourceLine: 'the words of the page', groupLabel: 'Sauce', isUserEntered: false };

        expect(publicLineSchema.parse(full)).toStrictEqual(line);
    });
});
