/**
 * The `mdSnug` button: the row buttons and "Close" of the timer section.
 *
 * Mutation lens: give it the large button's floor, or change the height in one place only, and a row fails.
 */
import { describe, expect, it } from 'vitest';

import { BUTTON_VISUAL_HEIGHT } from '../props.js';
import { snugButtonHeight, snugButtonWidth } from '../snugSize.js';
import { buttonSquareClass, buttonSurfaceClass } from '../surfaceClass.js';

describe('mdSnug', () => {
    it.each([
        [1, 48],
        [1.5, 52],
        [2, 64],
    ])('at a text scale of %s is %i high, and a sign alone as wide', (scale, height) => {
        expect(snugButtonHeight(scale, 'mdSnug')).toBe(height);
        expect(snugButtonWidth(scale, undefined, false, 'mdSnug')).toBe(height);
    });

    it('has 48 as its height at the default text size', () => {
        expect(BUTTON_VISUAL_HEIGHT.mdSnug).toBe(48);
    });

    it('draws on web the height the fits read', () => {
        expect(buttonSurfaceClass('actionSoft', { size: 'mdSnug' })).toContain('min-h-[max(48px,1.5rem+16px)]');
        expect(buttonSquareClass('mdSnug')).toContain('w-[max(48px,1.5rem+16px)]');
    });
});
