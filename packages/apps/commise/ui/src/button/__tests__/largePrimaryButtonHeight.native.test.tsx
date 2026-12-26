/**
 * The height a large native primary Button really has at a text scale: its visual height, or its two paddings and one
 * label line at the capped scale when that is taller, rounded up to a device pixel. It draws no outline. The alarm's
 * height budget reads it for Stop.
 */
import { PixelRatio } from 'react-native';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

vi.mock('react-native', async (importOriginal) => {
    const actual = await importOriginal<typeof import('react-native')>();

    return { ...actual, Platform: { ...actual.Platform, OS: 'ios' } };
});

import { largePrimaryButtonHeight } from '../largePrimaryButtonHeight.native.js';

afterEach(() => {
    vi.restoreAllMocks();
});

describe('largePrimaryButtonHeight', () => {
    beforeEach(() => {
        vi.spyOn(PixelRatio, 'get').mockReturnValue(3);
    });

    it('is the large visual height while the label line is short', () => {
        expect(largePrimaryButtonHeight(1)).toBe(52);
    });

    it('is 56 1/3 pt at 2x on a 3x screen: two 8 pt paddings and a 40.001 pt label line, rounded up, no outline', () => {
        expect(largePrimaryButtonHeight(2)).toBeCloseTo(56.3333, 3);
    });

    it('stops growing at the 2x cap', () => {
        expect(largePrimaryButtonHeight(3)).toBeCloseTo(56.3333, 3);
    });

    it('rounds up to the pixel grid of the screen: 56.5 pt on a 2x screen', () => {
        vi.spyOn(PixelRatio, 'get').mockReturnValue(2);
        expect(largePrimaryButtonHeight(2)).toBe(56.5);
    });
});
