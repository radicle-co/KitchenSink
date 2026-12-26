/**
 * The height a medium native secondary Button really has at a text scale: the touch floor, or its two paddings, one
 * label line and its two outline widths at the capped scale when that is taller, rounded up to a device pixel. A scroll
 * region that must hold one such button reads it.
 */
import { PixelRatio } from 'react-native';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

const platform = vi.hoisted((): { os: 'ios' | 'android' } => ({ os: 'ios' }));

vi.mock('react-native', async (importOriginal) => {
    const actual = await importOriginal<typeof import('react-native')>();

    return {
        ...actual,
        Platform: {
            ...actual.Platform,
            get OS() {
                return platform.os;
            },
        },
    };
});

import { mediumSecondaryButtonHeight } from '../mediumSecondaryButtonHeight.native.js';

afterEach(() => {
    vi.restoreAllMocks();
    platform.os = 'ios';
});

describe('mediumSecondaryButtonHeight', () => {
    beforeEach(() => {
        vi.spyOn(PixelRatio, 'get').mockReturnValue(3);
    });

    it('is the touch floor while the label line is short: 44 on iOS, 48 on Android', () => {
        expect(mediumSecondaryButtonHeight(1)).toBe(44);
        platform.os = 'android';
        expect(mediumSecondaryButtonHeight(1)).toBe(48);
    });

    it('is 58 1/3 pt at 2x on a 3x screen: two 8 pt paddings, a 40.001 pt label line and two 1 pt outlines, rounded up', () => {
        expect(mediumSecondaryButtonHeight(2)).toBeCloseTo(58.3333, 3);
    });

    it('stops growing at the 2x cap: the same 58 1/3 pt at scale 3', () => {
        expect(mediumSecondaryButtonHeight(3)).toBeCloseTo(58.3333, 3);
    });

    it('rounds up to the pixel grid of the screen: 58.5 pt on a 2x screen', () => {
        vi.spyOn(PixelRatio, 'get').mockReturnValue(2);
        expect(mediumSecondaryButtonHeight(2)).toBe(58.5);
    });

    it('never falls below the floor for a text scale under 1', () => {
        expect(mediumSecondaryButtonHeight(0.8)).toBe(44);
    });
});
