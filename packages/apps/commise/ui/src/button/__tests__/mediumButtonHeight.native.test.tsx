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

import { scaledLeading } from '../../text/scaledType.js';
import { BUTTON_LABEL_ROLE } from '../props.js';
import { mediumButtonHeight } from '../mediumButtonHeight.native.js';
import { BUTTON_PILL_PADDING_VERTICAL } from '../surfacePaint.native.js';

afterEach(() => {
    platform.os = 'ios';
});

describe('mediumButtonHeight', () => {
    const pill = (fontScale: number): number =>
        2 * BUTTON_PILL_PADDING_VERTICAL + scaledLeading(BUTTON_LABEL_ROLE, fontScale);

    it('is the touch floor while the label line is short: 44 on iOS, 48 on Android', () => {
        expect(pill(1)).toBeLessThan(44);
        expect(mediumButtonHeight(1)).toBe(44);
        platform.os = 'android';
        expect(mediumButtonHeight(1)).toBe(48);
    });

    it("is the Button's own two paddings plus its scaled label line once that is taller than the floor", () => {
        expect(pill(2)).toBeGreaterThan(44);
        expect(mediumButtonHeight(2)).toBe(pill(2));
    });

    it('follows the type system at large scales, not a number of its own', () => {
        expect(mediumButtonHeight(3)).toBe(pill(3));
    });
});
