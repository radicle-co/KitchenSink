/**
 * The time cut into its figures and its units, so the units can be set small (C12).
 *
 * Mutation lens: treat a colon as a unit, or drop a space, and a row fails.
 */
import { describe, expect, it } from 'vitest';

import { timeParts } from '../timeParts.js';

const words = (text: string) => timeParts(text).map(({ text: part, unit }) => (unit ? `[${part}]` : part));

describe('timeParts', () => {
    it.each([
        ['3:12', ['3:12']],
        ['19 min', ['19', ' ', '[min]']],
        ['1 h 05', ['1', ' ', '[h]', ' ', '05']],
        ['5 Min.', ['5', ' ', '[Min.]']],
    ])('cuts %s', (text, parts) => {
        expect(words(text)).toEqual(parts);
    });
});
