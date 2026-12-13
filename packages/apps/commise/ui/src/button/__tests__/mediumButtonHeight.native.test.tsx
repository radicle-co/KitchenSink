/**
 * The height a medium native Button really has at a text scale: the touch floor, or its two paddings plus one label
 * line at the capped scale when that is taller. A scroll region that must hold one such button reads it.
 */
import { afterEach, describe, expect, it, vi } from 'vitest';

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

import { scaledTypeSize } from '../../text/scaledType.js';
import { BUTTON_LABEL_ROLE } from '../props.js';
import { mediumButtonHeight } from '../mediumButtonHeight.native.js';
import { BUTTON_OUTLINE_WIDTH, BUTTON_PILL_PADDING_VERTICAL } from '../surfacePaint.native.js';
import { visualHeightOf } from '../visualHeight.native.js';

afterEach(() => {
    platform.os = 'ios';
});

describe('mediumButtonHeight', () => {
    it('is the touch floor while the label line is short: 44 on iOS, 48 on Android', () => {
        expect(mediumButtonHeight(1)).toBe(44);
        platform.os = 'android';
        expect(mediumButtonHeight(1)).toBe(48);
    });

    it('is 58 at 2x (to the pixel snap): two 8 pt paddings, a 40 pt label line and two 1 pt outlines', () => {
        expect(mediumButtonHeight(2)).toBeCloseTo(58, 1);
    });

    it("follows the Button's own constants and the type system, not a number of its own", () => {
        const label = scaledTypeSize(BUTTON_LABEL_ROLE, 3).lineHeight;

        expect(mediumButtonHeight(3)).toBe(
            Math.max(visualHeightOf('md'), 2 * BUTTON_PILL_PADDING_VERTICAL + label + 2 * BUTTON_OUTLINE_WIDTH),
        );
    });

    it('stops growing at the 2x cap: 58 at scale 3 too', () => {
        expect(mediumButtonHeight(3)).toBeCloseTo(58, 1);
    });

    it('never falls below the floor for a text scale under 1', () => {
        expect(mediumButtonHeight(0.8)).toBe(44);
    });
});
