/**
 * The numbers of the `lgSnug` button, which the cooking page's fits read, held to what both platforms draw.
 *
 * Mutation lens: change a pad, the floor or the leading in one place, and a row fails.
 */
import { describe, expect, it } from 'vitest';

import { labelWidth } from '../../lineFit/labelFit.js';
import { snugButtonHeight, snugButtonWidth } from '../snugSize.js';
import { buttonSurfaceClass } from '../surfaceClass.js';

describe('snugButtonHeight', () => {
    it.each([
        [1, 52],
        [1.5, 52],
        [2, 64],
    ])('at a text scale of %s is %i', (scale, height) => {
        expect(snugButtonHeight(scale)).toBe(height);
    });

    it('is the height the web class draws', () => {
        expect(buttonSurfaceClass('soft', { size: 'lgSnug' })).toContain('min-h-[max(52px,1.5rem+16px)]');
    });
});

describe('snugButtonWidth', () => {
    const word = labelWidth('Ingredients', 'interSemibold', 16);

    it('is the word, the web class’s two inline pads', () => {
        const pad = Number(/px-\[(\d+)px\]/.exec(buttonSurfaceClass('soft', { size: 'lgSnug' }))?.[1]);

        expect(snugButtonWidth(1, 'Ingredients')).toBeCloseTo(word + 2 * pad);
    });

    it('adds the glyph and its gap, which grow with the text but for the gap', () => {
        expect(snugButtonWidth(2, 'Ingredients', true)).toBeCloseTo(2 * word + 2 * 12 + 2 * 20 + 8);
    });

    it.each([
        [1, 52],
        [2, 64],
    ])('is as wide as it is high for a sign alone, at %s', (scale, side) => {
        expect(snugButtonWidth(scale)).toBe(side);
    });

    it('is never narrower than it is high', () => {
        expect(snugButtonWidth(1, 'I')).toBe(52);
    });
});
